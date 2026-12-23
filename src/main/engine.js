'use strict';
const path = require('path');
const store = require('./store');
const S = require('./sources');
const jadarat = require('./sources/jadarat');
const LI = require('./sources/linkedin');
const ext = require('./sources/external');
const social = require('./sources/social');
const inbox = require('./inbox');
const mailer = require('./mailer');
const ai = require('./ai');
const B = require('./browser');
const drivers = require('./drivers');
const bridge = require('./bridge');
const { evaluate, extractEmails, maybeAbroad } = require('./filters');

let running = false;
let stopRequested = false;
let progressCb = () => {};
function onProgress(cb) { progressCb = cb; }
function isRunning() { return running; }
function stop() { if (running) stopRequested = true; }

// Stops LinkedIn for 24h the moment LinkedIn shows a warning or a check.
function liPause() {
  store.update(s => { s.linkedin.pauseUntil = new Date(Date.now() + 24 * 3600e3).toISOString(); });
  progressCb({ type: 'log', text: 'LinkedIn طلب تحقق أو طلّع تحذير، وقّفته 24 ساعة للأمان' });
  try { notifyRef && notifyRef('وقّفت LinkedIn للأمان', 'LinkedIn طلب تحقق. وقّفت التقديم الآلي فيه 24 ساعة. افتح LinkedIn في كروم وتأكد إن كل شي تمام.'); } catch { }
}
// Wraps a driver: after every page load, checks for LinkedIn security checks.
function guard(d) {
  return { ...d, load: async (url, wait) => { await d.load(url, wait); const i = await d.run('pageInfo').catch(() => null); if (i && i.challenge && /linkedin\.com/.test(i.url)) throw new Error('LI_CHALLENGE'); } };
}
let notifyRef = null;

function cvPath(st) { const f = st.profile.cvFile; return f && /^cv-[0-9a-f]{12}\.(pdf|docx?)$/.test(f) ? path.join(store.cvDir(), f) : ''; }
function today() { return new Date().toLocaleDateString('en-CA'); }
function appliedToday(st) {
  return Object.values(st.jobs).filter(j => j.status === 'applied' && j.appliedAt && new Date(j.appliedAt).toLocaleDateString('en-CA') === today()).length;
}
function mailReady(st) { return !!(st.mail.user && st.mail.pass); }

function record(job, patch) {
  for (const k of Object.keys(patch)) if (patch[k] === undefined) delete patch[k];
  store.update(s => { s.jobs[job.id] = { ...(s.jobs[job.id] || job), ...patch, id: job.id, seenAt: s.jobs[job.id]?.seenAt || new Date().toISOString() }; });
}

async function emailApply(job, to) {
  const st = store.get();
  const subject = mailer.fill(st.profile.subjectTemplate, { title: job.title, name: st.profile.fullName });
  let body = null;
  if (ai.enabled(st.ai.keys) && job.text) body = await ai.coverNote(st.ai.keys, st.profile, job).catch(() => null);
  const r = await mailer.sendApplication({ mail: st.mail, profile: st.profile, cvPath: cvPath(st), to, title: job.title, subject, body });
  record(job, { status: 'applied', method: 'إيميل', email: to, subject, messageId: r.messageId, appliedAt: new Date().toISOString(), reason: 'أُرسلت السيرة بالإيميل' });
}

function applyResult(job, r, summary) {
  const now = new Date().toISOString();
  if (r.status === 'applied') { record(job, { status: 'applied', method: r.method || job.source, appliedAt: now, reason: r.reason || 'تم التقديم', extUrl: r.extUrl }); summary.applied++; }
  else if (r.status === 'skipped') { record(job, { status: 'skipped', reason: r.reason }); summary.skipped++; }
  else if (r.status === 'needs_action') { record(job, { status: 'needs_action', action: r.action || 'open', reason: r.reason, extUrl: r.extUrl }); summary.needs++; }
  else if (r.status === 'dry') { record(job, { status: 'needs_action', action: 'open', reason: r.reason }); summary.needs++; }
  else { record(job, { status: 'error', reason: r.reason || 'خطأ' }); summary.errors++; }
}

async function runNow({ notify, reason = 'manual' } = {}) {
  if (running) return { busy: true };
  running = true; stopRequested = false; notifyRef = notify || null;
  const log = (m) => progressCb({ type: 'log', text: m });
  const step = (m) => progressCb({ type: 'step', text: m });
  const summary = { at: new Date().toISOString(), reason, found: 0, matched: 0, applied: 0, needs: 0, skipped: 0, followups: 0, errors: 0, connects: 0, replies: 0, messages: 0 };
  const loginNeeded = [];
  let liD = null; let liDay = null;
  const stopped = () => stopRequested;
  try {
    const st = store.get();
    const p = st.profile;
    if (!require('electron').net.isOnline()) { summary.offline = true; throw new Error('ما فيه اتصال بالإنترنت'); }
    const limit = Math.max(0, Number(p.dailyLimit || 25) - appliedToday(st));
    const known = (id) => { const j = store.get().jobs[id]; return !!j && !(j.status === 'skipped' && j.reason === 'المسمى ما يطابق تخصصك'); };   // retry title-only skips when matching improves
    const ctxBase = { profile: p, aiKeys: st.ai.keys, cvPath: cvPath(st), evaluate: (j) => evaluate(j, p) };

    // LinkedIn session (only if the user turned it on and accepted the risk)
    // LinkedIn: "safe" mode never touches the account (public search + you press Apply).
    // "auto" mode drives the user's own Chrome through the extension, with strict limits.
    const liOn = !!st.sources.linkedin;
    const L = st.linkedin;
    let liLogged = false; let liNote = '';
    liDay = (L.daily && L.daily.date === today()) ? { ...L.daily } : { date: today(), applied: 0, connects: 0 };
    const hour = new Date().getHours();
    if (liOn && L.mode === 'auto' && L.accepted) {
      if (L.pauseUntil && Date.parse(L.pauseUntil) > Date.now()) liNote = 'LinkedIn موقوف مؤقتاً للأمان لين ' + new Date(L.pauseUntil).toLocaleString('ar-SA');
      else if (hour < 7 || hour >= 23) liNote = 'ما أشغّل LinkedIn بالليل (11م–7ص) للأمان';
      else if (!bridge.connected()) { liNote = 'افتح كروم وتأكد إن إضافة «مساعد التوظيف» متصلة'; loginNeeded.push('إضافة كروم'); }
      else {
        step('أشيك LinkedIn في كروم…');
        liD = guard(drivers.chrome(bridge, st.profile.cvName));
        liLogged = await LI.isLoggedIn(liD).catch(e => { if (e.message === 'LI_CHALLENGE') liPause(); return false; });
        store.update(s => { s.linkedinSignedIn = liLogged; });
        if (!liLogged) loginNeeded.push('LinkedIn');
      }
      if (liNote) log(liNote);
    }

    // 1) Collect
    let all = [];
    const collect = async (label, fn) => { if (stopped()) return; step(`أبحث في ${label}…`); try { all.push(...await fn()); } catch (e) { log(`${label}: ${e.message}`); } };
    if (liOn) await collect('LinkedIn', async () => {
      // Signed-in Chrome first (what a person sees); public search only as a fallback.
      if (liLogged) { const j = await LI.searchJobsChrome(liD, p, log).catch(e => { if (e.message === 'LI_CHALLENGE') { liPause(); liLogged = false; } return []; }); if (j.length) return j; }
      const r = await LI.searchJobs(p, log); return r.jobs;
    });
    if (liLogged && st.sources.linkedinPosts) await collect('منشورات LinkedIn', () => LI.posts(liD, p, log).catch(e => { if (e.message === 'LI_CHALLENGE') { liPause(); liLogged = false; } return []; }));
    if (st.sources.workable) await collect('Workable', () => S.workable(p, log));
    if (st.sources.jobsArab) await collect('وظائف العرب', () => S.jobsArab(p, log));
    if (st.sources.mourjan) await collect('مرجان', () => S.mourjan(p, log));
    if (st.sources.google) await collect('قوقل', () => social.google(p, log));
    if (st.sources.x) await collect('X', async () => { const r = await social.x(p, log); if (r.needsLogin) loginNeeded.push('X'); return r.jobs; });
    const uniq = new Map(); for (const j of all) if (j.id && !uniq.has(j.id)) uniq.set(j.id, j);
    all = [...uniq.values()].filter(j => !known(j.id));
    summary.found = all.length;

    // 2) Filter + apply
    step('أفرز الوظايف وأقدّم…');
    let liCount = 0; let extWin = null;
    for (const job of all) {
      if (stopped()) break;
      let ev = evaluate(job, p);
      if (!ev.ok) { record(job, { status: 'skipped', reason: ev.reason }); summary.skipped++; continue; }
      if (job.applyType === 'reveal') {            // jobs-arab: read full ad first
        const d = await S.jobsArabDetails(job);
        job.text = d.text; job.emails = d.emails;
        ev = evaluate(job, p);
        if (!ev.ok) { record(job, { status: 'skipped', reason: ev.reason }); summary.skipped++; continue; }
        await B.sleep(800);
      }
      summary.matched++;
      const room = summary.applied < limit;
      const emails = job.emails?.length ? job.emails : extractEmails(job.text || '');

      if (job.applyType === 'linkedin') {
        const cap = Math.min(Number(L.perRun || 15), Number(L.applyDaily || 15) - liDay.applied);
        if (liLogged && room && liCount < cap) {
          step(`أقدّم في LinkedIn: ${job.title}`);
          liCount++;
          const r = await LI.apply(liD, job, { ...ctxBase, note: null, external: L.external, easyApply: L.easyApply }).catch(e => ({ status: 'error', reason: e.message }));
          if (r.reason === 'LI_CHALLENGE') { liPause(); liLogged = false; record(job, { status: 'needs_action', action: 'li_assist', reason: 'جاهزة: افتح وقدّم بنفسك' }); summary.needs++; continue; }
          applyResult(job, r, summary);
          if (r.status === 'applied') { liDay.applied++; log(`قدّمت في LinkedIn: ${job.title}`); }
          // A person spends minutes on a real application, seconds on an ad they pass on.
          await B.sleep(r.status === 'applied' ? 60000 + Math.random() * 120000 : 12000 + Math.random() * 20000);
        } else {
          const why = L.mode !== 'auto' ? 'جاهزة: افتحها في LinkedIn وقدّم بضغطة' : liNote || (liLogged ? 'وصلنا حد LinkedIn لليوم، بتتقدّم الجولة الجاية' : 'سجّل دخول LinkedIn في كروم');
          record(job, { status: 'needs_action', action: 'li_assist', reason: why }); summary.needs++;
        }
        continue;
      }
      const sentTo = new Set(Object.values(store.get().jobs).filter(j => j.method === 'إيميل' && j.email).map(j => j.email.toLowerCase()));
      if (emails.length && sentTo.has(emails[0].toLowerCase())) { record(job, { status: 'skipped', reason: 'أرسلت لنفس الإيميل قبل' }); summary.skipped++; continue; }
      if (emails.length && maybeAbroad(job, emails[0], p)) {
        record(job, { status: 'needs_action', action: 'open', reason: 'الإعلان ما يذكر المدينة وممكن يكون برا السعودية: تأكد قبل ترسل' }); summary.needs++; continue;
      }
      if (emails.length && mailReady(st) && room) {
        try { step(`أرسل سيرتك: ${job.title}`); await emailApply(job, emails[0]); summary.applied++; log(`قدّمت بالإيميل: ${job.title}`); }
        catch (e) { record(job, { status: 'error', reason: 'فشل الإرسال: ' + e.message }); summary.errors++; }
        await B.sleep(3000);
        continue;
      }
      if (job.applyType === 'reveal') { record(job, { status: 'needs_action', action: 'reveal', reason: 'الإيميل مخفي خلف تحقق: اضغط «اكشف وقدّم»' }); summary.needs++; continue; }
      if (job.source === 'Workable' && room && job.url) {
        step(`أقدّم في موقع الشركة: ${job.title}`);
        extWin = extWin || B.makeWindow();
        const xd = drivers.electron(extWin);
        await xd.load(job.url, 3500);
        const r = await ext.applyHere(xd, job, { ...ctxBase, note: null }).catch(e => ({ status: 'error', reason: e.message }));
        applyResult(job, r, summary);
        await B.sleep(3000);
        continue;
      }
      const why = emails.length && !mailReady(st) ? 'جهّز إيميلك في الإعدادات' : job.applyType === 'post' ? 'منشور بدون إيميل: افتحه وتواصل مع صاحبه' : 'التقديم من موقع الإعلان';
      record(job, { status: 'needs_action', action: 'open', reason: why }); summary.needs++;
    }
    if (extWin) extWin.destroy();

    // 3) Jadarat (only works while the user is signed in)
    if (st.sources.jadarat && !stopped()) {
      step('أشيك جدارات…');
      const left = Math.max(0, limit - summary.applied);
      const r = await jadarat.run(p, { limit: left, isKnown: known, log });
      store.update(s => { s.jadaratSignedIn = r.signedIn; });
      if (!r.signedIn) loginNeeded.push('جدارات');
      for (const x of r.results) {
        record(x.job, { status: x.status, reason: x.reason, method: 'جدارات', appliedAt: x.status === 'applied' ? new Date().toISOString() : undefined });
        if (x.status === 'applied') summary.applied++; else if (x.status === 'skipped') summary.skipped++; else summary.errors++;
      }
    }

    // 4) LinkedIn: recruiters + messages
    if (liLogged && !stopped()) {
      const cLeft = Math.min(Number(L.connectPerRun || 8), Number(L.connectDaily || 8) - liDay.connects);
      if (L.connect && cLeft > 0) {
        step('أتواصل مع الريكروترز…');
        const done = await LI.connectRecruiters(liD, p, cLeft, log).catch(e => { if (e.message === 'LI_CHALLENGE') liPause(); return []; });
        summary.connects = done.length; liDay.connects += done.length;
        if (done.length) log('أرسلت دعوات لـ: ' + done.join('، '));
      }
      if (st.linkedin.inbox) {
        step('أشيك رسائل LinkedIn…');
        const threads = liLogged ? await LI.inbox(liD, log).catch(() => []) : [];
        for (const t of threads) {
          const key = t.url;
          if (store.get().linkedin.seen[key] === t.snippet) continue;
          let draft = null;
          if (ai.enabled(st.ai.keys)) draft = await ai.draftReply(st.ai.keys, p, t.thread).catch(() => null);
          let sent = false;
          if (draft && st.linkedin.autoReply) { try { await LI.sendMessage(liD, t.url, draft); sent = true; } catch (e) { log('رد LinkedIn: ' + e.message); } }
          store.update(s => {
            s.linkedin.seen[key] = t.snippet;
            const ks = Object.keys(s.linkedin.seen); for (const k of ks.slice(0, Math.max(0, ks.length - 500))) delete s.linkedin.seen[k];
            s.replies.unshift({ id: 'lm:' + Date.now() + Math.random().toString(36).slice(2, 6), channel: 'linkedin', from: t.name, subject: 'رسالة LinkedIn', text: t.thread.slice(0, 3000), url: t.url, date: new Date().toISOString(), kind: inbox.classify(t.thread, ''), draft: draft || '', sent });
            s.replies = s.replies.slice(0, 300);
          });
          summary.messages++;
        }
      }
    }

    // 5) Gmail: replies from companies
    if (mailReady(st) && !stopped()) {
      step('أشيك إيميلك على ردود الشركات…');
      try {
        const since = st.inboxSince || new Date(Date.now() - 14 * 864e5).toISOString();
        const msgs = await inbox.checkReplies({ mail: st.mail, jobs: store.get().jobs, sinceISO: since, log });
        const seenIds = new Set(store.get().replies.map(r => r.messageId).filter(Boolean));
        for (const m of msgs) {
          if (seenIds.has(m.messageId) || !m.jobId) continue;      // only real replies to applications we sent
          let draft = null;
          if (ai.enabled(st.ai.keys) && m.kind !== 'rejection') {
            draft = await ai.draftReply(st.ai.keys, p, m.text, m.subject).catch(() => null);
            if (draft) await inbox.saveDraft({ mail: st.mail, to: m.from, subject: /^re:/i.test(m.subject) ? m.subject : 'Re: ' + m.subject, text: draft, inReplyTo: m.messageId }).catch(() => {});
          }
          store.update(s => {
            s.replies.unshift({ id: 'em:' + m.messageId, messageId: m.messageId, channel: 'email', fromAddr: m.from, from: m.fromName ? `${m.fromName} <${m.from}>` : m.from, subject: m.subject, text: m.text, date: m.date, jobId: m.jobId, kind: m.kind, draft: draft || '' });
            s.replies = s.replies.slice(0, 300);
            if (m.jobId && s.jobs[m.jobId]) s.jobs[m.jobId].status = m.kind === 'rejection' ? 'rejected' : m.kind === 'interview' ? 'interview' : m.kind === 'offer' ? 'offer' : 'replied';
          });
          summary.replies++;
        }
        store.update(s => { s.inboxSince = new Date(Date.now() - 864e5).toISOString(); });
      } catch (e) { log('الإيميل: ' + e.message); }
    }

    // 6) One polite follow-up per email application
    if (mailReady(st) && Number(p.followupDays) > 0 && !stopped()) {
      step('أرسل المتابعات…');
      const due = Object.values(store.get().jobs).filter(j => j.status === 'applied' && j.method === 'إيميل' && !j.followedUpAt && j.email && j.appliedAt && !maybeAbroad(j, j.email, p) &&
        (Date.now() - Date.parse(j.appliedAt)) / 864e5 >= Number(p.followupDays)).slice(0, 5);
      for (const j of due) {
        try { await mailer.sendFollowup({ mail: st.mail, profile: p, job: j }); record(j, { followedUpAt: new Date().toISOString() }); summary.followups++; }
        catch (e) { log('متابعة فشلت: ' + e.message); }
        await B.sleep(3000);
      }
    }
  } catch (e) {
    summary.errors++; log('خطأ: ' + e.message);
  } finally {
    if (liD) await liD.close().catch(() => {});
    if (liDay) store.update(s => { s.linkedin.daily = liDay; });
    summary.loginNeeded = loginNeeded;
    summary.stopped = stopRequested;
    store.update(s => { s.runs.unshift(summary); s.runs = s.runs.slice(0, 60); s.lastRunDate = today(); });
    running = false; stopRequested = false;
    progressCb({ type: 'done', summary });
  }
  if (notify) {
    if (loginNeeded.length) notify('يحتاج تسجيل دخولك', `سجّل دخولك في: ${loginNeeded.join('، ')} من البرنامج، وأكمل عنك.`);
    const msg = summary.offline ? 'ما قدرت أدوّر لأن الجهاز مو متصل بالإنترنت. بحاول في الموعد الجاي، أو اضغط «قدّم الحين».'
      : `قدّمت على ${summary.applied}، تحتاجك ${summary.needs}، ردود جديدة ${summary.replies + summary.messages}.`;
    notify('خلصت جولة التقديم', msg);
    if (summary.replies + summary.messages > 0) notify('جاك رد! 📩', 'فيه ردود جديدة من شركات. افتح البرنامج ← الردود.');
  }
  return summary;
}

// User-assisted: open the ad, the user solves the site check, we catch the
// email the moment it appears and send the application.
async function revealAndApply(jobId) {
  const st = store.get(); const job = st.jobs[jobId];
  if (!job) throw new Error('الوظيفة غير موجودة');
  if (!mailReady(st)) throw new Error('جهّز إيميلك في الإعدادات أول');
  const win = B.makeWindow({ show: true, title: 'اضغط «عرض بيانات الاتصال» وحل التحقق' });
  await B.load(win, job.url, 1000);
  const deadline = Date.now() + 4 * 60 * 1000;
  while (Date.now() < deadline && !win.isDestroyed()) {
    const emails = await B.run(win, () => {
      const t = (document.querySelector('#contactData')?.innerText || '') + ' ' + (document.querySelector('article')?.innerText || '');
      return (t.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []);
    }).catch(() => []);
    const clean = extractEmails(emails.join(' '));
    if (clean.length) {
      win.destroy();
      await emailApply(job, clean[0]);
      return { applied: true, email: clean[0] };
    }
    await B.sleep(1500);
  }
  if (!win.isDestroyed()) win.destroy();
  return { applied: false };
}

// Opens a site inside the app's own browser (shared login session for that site).
function openSite(url, title, partition) {
  let host = '';
  try { const u = new URL(String(url)); if (u.protocol !== 'https:') throw 0; host = u.hostname.toLowerCase(); } catch { throw new Error('رابط غير آمن'); }
  const on = (d) => host === d || host.endsWith('.' + d);
  // Pick the signed-in partition by the real host only (never by a substring of the URL).
  const part = [LI.PART, social.XPART, B.PARTITION].includes(partition) ? partition
    : on('linkedin.com') ? LI.PART : (on('x.com') || on('twitter.com')) ? social.XPART : undefined;
  const win = B.makeWindow({ show: true, title: title || '', partition: part });
  B.load(win, url, 0);
  return win;
}

// Jadarat sign-in. Its firewall sometimes answers with a bare "Request Rejected"
// page (often a stuck session): explain it, and offer to start a fresh session.
const JD_HOSTS = /(^|\.)(jadarat\.sa|nafath\.sa|iam\.gov\.sa|hrdf\.org\.sa|taqat\.sa)$/;
async function resetJadarat() {
  const ses = B.sitesSession();
  for (const c of await ses.cookies.get({})) {
    const h = String(c.domain || '').replace(/^\./, '');
    if (JD_HOSTS.test(h)) await ses.cookies.remove(`https://${h}${c.path || '/'}`, c.name).catch(() => {});
  }
  for (const origin of ['https://jadarat.sa', 'https://www.jadarat.sa']) await ses.clearStorageData({ origin }).catch(() => {});
  store.update(s => { s.jadaratSignedIn = false; });
}
let jdWin = null;
async function jadaratLogin(fresh) {
  if (jdWin && !jdWin.isDestroyed()) { if (!fresh) { jdWin.show(); jdWin.focus(); return true; } jdWin.destroy(); }
  if (fresh) { if (running) throw new Error('انتظر لين تخلص الجولة وجرّب'); await resetJadarat(); }
  const w = jdWin = openSite(jadarat.EXPLORE, 'سجّل دخولك في جدارات بنفاذ ثم أغلق النافذة');
  w.webContents.on('did-finish-load', async () => {
    const t = await B.run(w, () => document.title + ' ' + (document.body ? document.body.innerText.slice(0, 300) : '')).catch(() => '');
    if (!/requested URL was rejected/i.test(t) || w.isDestroyed()) return;
    const r = await require('electron').dialog.showMessageBox(w, { type: 'warning', title: 'جدارات', buttons: ['ابدأ من جديد', 'سكّر'], defaultId: 0, cancelId: 1,
      message: 'موقع جدارات رفض الطلب', detail: 'هذا من جدار الحماية في موقعهم. اضغط «ابدأ من جديد» عشان أمسح جلسة جدارات القديمة وأفتحها لك. إذا تكررت: طفّ الـVPN، أو جرّب نت ثاني، أو انتظر شوي.' });
    if (w.isDestroyed()) return;
    if (r.response === 0) jadaratLogin(true).catch(() => {}); else w.close();
  });
  return true;
}

async function sendLinkedInReply(replyId, text) {
  const r = store.get().replies.find(x => x.id === replyId);
  if (!r || r.channel !== 'linkedin' || !r.url) throw new Error('الرسالة غير موجودة');
  if (!bridge.connected()) throw new Error('افتح كروم وتأكد إن إضافة «مساعد التوظيف» متصلة');
  const d = guard(drivers.chrome(bridge, store.get().profile.cvName));
  try { await LI.sendMessage(d, r.url, text); } finally { await d.close(); }
  store.update(s => { const x = s.replies.find(y => y.id === replyId); if (x) { x.sent = true; x.draft = text; } });
  return true;
}

async function sendEmailReply(replyId, text) {
  const st = store.get();
  const r = st.replies.find(x => x.id === replyId);
  if (!r || r.channel !== 'email') throw new Error('الرسالة غير موجودة');
  const to = r.fromAddr || (String(r.from).match(/<([^<>]+)>\s*$/) || [])[1] || r.from;
  await mailer.sendApplication({ mail: st.mail, profile: st.profile, cvPath: '', to, title: '', subject: /^re:/i.test(r.subject) ? r.subject : 'Re: ' + r.subject, inReplyTo: r.messageId, body: text });
  store.update(s => { const x = s.replies.find(y => y.id === replyId); if (x) { x.sent = true; x.draft = text; } });
  return true;
}

// Fills a real LinkedIn application up to the last step, then cancels. Nothing is sent.
async function testApply(url) {
  if (running) throw new Error('انتظر لين تخلص الجولة');
  const id = (/^https:\/\/www\.linkedin\.com\/jobs\/view\/(\d{1,20})\/?(?:[?#].*)?$/.exec(String(url || '')) || [])[1];
  if (!id) throw new Error('حط رابط وظيفة LinkedIn مثل https://www.linkedin.com/jobs/view/123…');
  if (!bridge.connected()) throw new Error('افتح كروم وتأكد إن الإضافة متصلة');
  const st = store.get();
  running = true;
  const d = guard(drivers.chrome(bridge, st.profile.cvName));
  const trace = [];
  try {
    const job = { id: 'test', title: '', url: `https://www.linkedin.com/jobs/view/${id}/`, text: '' };
    const r = await LI.apply(d, job, { profile: st.profile, aiKeys: st.ai.keys, cvPath: cvPath(st), evaluate: () => ({ ok: true }), note: null, external: true, easyApply: true, dryRun: true, trace });
    return { ...r, trace };
  } catch (e) { return { status: 'error', reason: e.message, trace }; }
  finally { try { await d.close(); } finally { running = false; } }
}

// Runs fn while holding the same lock as an application run, so scheduled runs and
// other Chrome work never drive the extension's tab at the same time.
async function exclusive(fn) {
  if (running) throw new Error('انتظر لين تخلص الجولة');
  running = true;
  try { return await fn(); } finally { running = false; }
}

module.exports = { jadaratLogin, exclusive, testApply, runNow, stop, revealAndApply, openSite, onProgress, isRunning, record, sendLinkedInReply, sendEmailReply };
