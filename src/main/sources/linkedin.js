'use strict';
// LinkedIn, run inside a window that uses the user's own LinkedIn sign-in
// (separate partition "persist:linkedin"). Gentle pace, daily limits.
//
// NOTE: LinkedIn's terms forbid automation; users accept this risk in the app.

const { net } = require('electron');
const B = require('../browser');
const F = require('../formfill');
const ext = require('./external');
const { extractEmails } = require('../filters');

const PART = 'persist:linkedin';
const BASE = 'https://www.linkedin.com';
const EN_CITY = {
  'الرياض': 'Riyadh', 'جدة': 'Jeddah', 'مكة': 'Makkah', 'المدينة': 'Medina', 'الدمام': 'Dammam', 'الخبر': 'Khobar', 'الطائف': 'Taif',
  'أبها': 'Abha', 'تبوك': 'Tabuk', 'بريدة': 'Buraydah', 'حائل': 'Hail', 'جازان': 'Jazan', 'نجران': 'Najran', 'الجبيل': 'Jubail', 'الأحساء': 'Al Ahsa', 'الخرج': 'Al Kharj'
};
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a));
const pause = (a = 1500, b = 3500) => B.sleep(rnd(a, b));

// Only real LinkedIn messaging-thread pages (urls come from the page, so check them).
function isThreadUrl(u) { try { const x = new URL(u); return x.protocol === 'https:' && x.hostname === 'www.linkedin.com' && /^\/messaging\/thread\/[^/]+\/?$/.test(x.pathname); } catch { return false; } }
function makeWin(show = false, title = 'LinkedIn') { return B.makeWindow({ show, title, partition: PART }); }

async function isLoggedIn(d) {
  await d.load(BASE + '/feed/', 3500);
  const u = (await d.url());
  if (/\/(login|authwall|checkpoint|signup|uas\/login)/.test(u)) return false;
  return d.run('liCheck').catch(() => false);
}

// ---------- 1) job search (public guest endpoint, no cookies) ----------
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
async function searchJobs(profile, log, stopped = () => false) {
  const out = [];
  const cities = (profile.cities.length ? profile.cities : ['الرياض']).slice(0, 3);
  const titles = profile.titles.slice(0, 10);
  for (const city of cities) {
    for (const q of titles) {
      if (stopped()) break;
      for (const start of [0, 25, 50]) {
        const url = `${BASE}/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=${encodeURIComponent(q)}&location=${encodeURIComponent((EN_CITY[city] || city) + ', Saudi Arabia')}&f_TPR=r604800&start=${start}`;
        try {
          const r = await net.fetch(url, { headers: { accept: 'text/html' } });
          if (r.status === 429) { log('LinkedIn: البحث العام مزحوم، بدوّر من كروم'); return { limited: true, jobs: out }; }
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const html = await r.text();
          const cards = html.split('data-entity-urn="urn:li:jobPosting:').slice(1);
          for (const c of cards) {
            const id = (c.match(/^(\d+)/) || [])[1]; if (!id) continue;
            const title = decode((c.match(/base-search-card__title[^>]*>([\s\S]*?)</) || [])[1] || '');
            const company = decode((c.match(/base-search-card__subtitle[^>]*>[\s\S]*?(?:<a[^>]*>)?([\s\S]*?)</) || [])[1] || '');
            const loc = decode((c.match(/job-search-card__location[^>]*>([\s\S]*?)</) || [])[1] || '');
            const posted = (c.match(/datetime="([^"]+)"/) || [])[1] || '';
            out.push({ id: 'li:' + id, source: 'LinkedIn', title, company, city: loc.split(',')[0] || city, url: `${BASE}/jobs/view/${id}/`, text: `${title} ${company} ${loc}`, posted, emails: [], applyType: 'linkedin' });
          }
          if (cards.length < 20) break;
        } catch (e) { log(`LinkedIn: ${q} — ${e.message}`); break; }
        await pause(3000, 6000);
      }
    }
  }
  const seen = new Set(); return { limited: false, jobs: out.filter(j => !seen.has(j.id) && seen.add(j.id)) };
}

// Logged-in search (in the user's Chrome) — used when the public endpoint is rate-limited.
function readJobCards() {
  const clean = (s) => String(s || '').replace(/[\u200e\u200f\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const out = [];
  for (const c of document.querySelectorAll('[componentkey^="job-card-component-ref-"], li[data-occludable-job-id], [data-job-id]')) {
    const id = (c.getAttribute('componentkey') || '').replace('job-card-component-ref-', '') || c.getAttribute('data-occludable-job-id') || c.getAttribute('data-job-id');
    if (!/^\d+$/.test(id || '')) continue;
    const lines = (c.innerText || '').split('\n').map(clean).filter(Boolean).filter(x => x !== '·');
    const title = (lines[0] || '').replace(/^(تم الاختيار،|Selected,)\s*/, '').replace(/\s*\((وظيفة تم التحقق منها|Verified job|with verification)\)\s*$/i, '');
    out.push({ id, title, company: lines[2] || '', loc: lines[3] || '', easy: /(التقدم السهل|Easy Apply)/i.test(c.innerText) });
  }
  const seen = new Set(); return out.filter(j => !seen.has(j.id) && seen.add(j.id));
}
function scrollJobList() {
  const list = document.querySelector('[componentkey="SearchResultsMainContent"], .jobs-search-results-list, main');
  const el = [...document.querySelectorAll('div')].find(d => d.scrollHeight > d.clientHeight + 200 && d.querySelector('[componentkey^="job-card-component-ref-"]')) || list;
  if (el) el.scrollTop += 1400;
  return true;
}

// Reads every title the user wrote (Arabic too), page after page, until a page brings nothing new.
const LI_PAGES = 4;
async function searchJobsChrome(d, profile, log, { stopped = () => false, step = () => {} } = {}) {
  const out = []; const ids = new Set();
  const cities = (profile.cities.length ? profile.cities : ['الرياض']).slice(0, 2);
  for (const city of cities) {
    for (const q of profile.titles.slice(0, 10)) {
      for (let page = 0; page < LI_PAGES; page++) {
      if (stopped()) return out;
      let fresh = 0;
      try {
        step(`أبحث في LinkedIn: ${q} (صفحة ${page + 1})`);
        await d.load(`${BASE}/jobs/search/?keywords=${encodeURIComponent(q)}&location=${encodeURIComponent((EN_CITY[city] || city) + ', Saudi Arabia')}&f_TPR=r2592000${page ? '&start=' + page * 25 : ''}`, 5000);
        // The list fills in while scrolling and may drop cards that left the screen: read after every scroll.
        const cards = new Map(); let still = 0;
        for (let i = 0; i < 10 && still < 2; i++) {
          const before = cards.size;
          for (const c of (await d.run('readJobCards')) || []) if (c.title) cards.set(c.id, c);
          still = cards.size === before ? still + 1 : 0;
          await d.run('scrollJobList'); await pause(1500, 3000);
        }
        for (const c of cards.values()) if (!ids.has(c.id) && ids.add(c.id) && ++fresh) out.push({ id: 'li:' + c.id, source: 'LinkedIn', title: c.title, company: c.company, city: c.loc.split(/[,(]/)[0].trim() || city, url: `${BASE}/jobs/view/${c.id}/`, text: `${c.title} ${c.company} ${c.loc}`, posted: '', emails: [], applyType: 'linkedin' });
      } catch (e) { if (e.message === 'LI_CHALLENGE') throw e; log(`LinkedIn بحث: ${q} — ${e.message}`); }
      await pause(6000, 14000);
      if (!fresh) break;
      }
    }
  }
  return out;
}

// ---------- 2) apply to one job (Easy Apply, or the company site) ----------
function liCheck() { return !!document.querySelector('nav, header') && !document.querySelector('input[type=password]'); }
function scrollDown(px) { window.scrollBy(0, px || 2000); return true; }
function readJobPage() {
  const clean = (s) => String(s || '').replace(/[\u200e\u200f\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const btns = [...document.querySelectorAll('button, a')];
  const easy = btns.find(b => /التقديم السهل|Easy Apply/i.test(b.getAttribute('aria-label') || '') || /^(Easy Apply|التقديم السريع|التقديم السهل)$/i.test(clean(b.innerText)));
  const applied = /(تم التقديم|Applied\b|قدّمت|You applied|تقدمت)/i.test(clean(document.querySelector('main')?.innerText || '').slice(0, 4000)) && !easy;
  const other = !easy && (btns.find(b => /(Apply|التقديم|التقدم).*(company|الشركة|website|موقع)/i.test(b.getAttribute('aria-label') || '')) ||
    btns.find(b => /^(تقديم|تطبيق|Apply|التقديم|Apply now|قدّم)$/i.test(clean(b.innerText))));
  let extUrl = '';
  if (other && other.href) { try { const u = new URL(other.href); extUrl = u.pathname.startsWith('/safety/go') ? (u.searchParams.get('url') || '') : (/linkedin\.com$/.test(u.host) ? '' : u.href); } catch { } }
  const closed = /(No longer accepting|لم يعد يقبل|لم تعد تقبل)/i.test(document.body.innerText);
  const desc = clean((document.querySelector('[data-testid="expandable-text-box"], #job-details, .jobs-description__content, article') || document.querySelector('main') || document.body).innerText).slice(0, 6000);
  if (easy) easy.setAttribute('data-musaed-apply', 'easy'); else if (other) other.setAttribute('data-musaed-apply', 'ext');
  return { easy: !!easy, ext: !!other, extUrl: /^https:\/\//.test(extUrl) ? extUrl : '', applied, closed, desc };
}


function dialogState() {
  const d = document.querySelector('dialog[open], [role=dialog][aria-modal=true], .jobs-easy-apply-modal');
  if (!d) return { open: false };
  const clean = (s) => String(s || '').replace(/[\u200e\u200f\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const t = clean(d.innerText);
  const sent = /(تم إرسال طلبك|Your application was sent|Application sent|تم إرسال الطلب|تم تقديم طلبك)/i.test(t);
  const btn = [...d.querySelectorAll('button')].map(b => clean(b.innerText));
  const err = [...d.querySelectorAll('[role=alert], .artdeco-inline-feedback--error, [data-test-form-element-error-messages]')].map(e => clean(e.innerText)).filter(Boolean).join(' | ');
  const hasFile = !!d.querySelector('input[type=file]');
  const resumeChosen = !!d.querySelector('input[type=radio]:checked') || /\.pdf|\.docx?/i.test(t);
  if (!d.id || !/^[A-Za-z][\w-]{0,80}$/.test(d.id)) d.id = 'musaed-dialog';
  return { open: true, sent, buttons: btn, err, hasFile, resumeChosen, files: (hasFile ? t : '').slice(0, 1500), id: d.id, heading: clean(d.querySelector('h2,h3')?.innerText || '') };
}

// ---- "mark" steps: find an element, tag it, return its selector. The driver
// then clicks/types on it like a person (real mouse & keyboard events).
function markApply() { return document.querySelector('[data-musaed-apply]') ? '[data-musaed-apply]' : ''; }
function markDialogBtn(re) {
  document.querySelectorAll('[data-musaed-btn]').forEach(e => e.removeAttribute('data-musaed-btn'));
  const d = document.querySelector('dialog[open], [role=dialog][aria-modal=true], .jobs-easy-apply-modal'); if (!d) return '';
  const rx = new RegExp(re, 'i');
  const b = [...d.querySelectorAll('button')].find(b => rx.test(b.innerText.replace(/[\u200e\u200f]/g, '').trim()) && !b.disabled);
  if (!b) return ''; b.setAttribute('data-musaed-btn', '1'); return '[data-musaed-btn="1"]';
}
function markDismiss() {
  document.querySelectorAll('[data-musaed-btn]').forEach(e => e.removeAttribute('data-musaed-btn'));
  const x = document.querySelector('dialog[open] button[aria-label="رفض"], dialog[open] button[aria-label="Dismiss"], [role=dialog] button[aria-label="Dismiss"], [role=dialog] button[aria-label="رفض"]');
  if (!x) return ''; x.setAttribute('data-musaed-btn', '1'); return '[data-musaed-btn="1"]';
}
function markDiscard() {
  document.querySelectorAll('[data-musaed-btn]').forEach(e => e.removeAttribute('data-musaed-btn'));
  const b = [...document.querySelectorAll('dialog[open] button, [role=alertdialog] button, [role=dialog] button')].find(b => /^(إهمال|Discard)$/.test(b.innerText.trim()));
  if (!b) return ''; b.setAttribute('data-musaed-btn', '1'); return '[data-musaed-btn="1"]';
}
function markConnect(i) {
  document.querySelectorAll('[data-musaed-btn]').forEach(e => e.removeAttribute('data-musaed-btn'));
  const b = [...document.querySelectorAll('main button, main a')].filter(b => /(توجيه الدعوة لـ|Invite .* to connect)/i.test(b.getAttribute('aria-label') || ''))[i || 0];
  if (!b) return null; b.setAttribute('data-musaed-btn', '1');
  const name = (b.getAttribute('aria-label') || '').replace(/^(توجيه الدعوة لـ|Invite)\s*/, '').replace(/\s*(للتواصل|to connect)$/, '').replace(/[\u200e\u200f]/g, '').trim();
  return { sel: '[data-musaed-btn="1"]', name };
}
function markNoNote() {
  document.querySelectorAll('[data-musaed-btn]').forEach(e => e.removeAttribute('data-musaed-btn'));
  const b = [...document.querySelectorAll('dialog[open] button, [role=dialog] button')].find(b => /(إرسال من دون ملاحظة|إرسال بدون ملاحظة|Send without a note|^إرسال$|^Send$)/.test(b.innerText.trim()));
  if (!b) return ''; b.setAttribute('data-musaed-btn', '1'); return '[data-musaed-btn="1"]';
}
function markMsgBox() { const b = document.querySelector('.msg-form__contenteditable, [contenteditable=true][role=textbox]'); if (!b) return ''; b.setAttribute('data-musaed-box', '1'); return '[data-musaed-box="1"]'; }
function markSend() { const b = document.querySelector('.msg-form__send-button, button[type=submit].msg-form__send-btn'); if (!b || b.disabled) return ''; b.setAttribute('data-musaed-send', '1'); return '[data-musaed-send="1"]'; }

async function tap(d, fn, ...args) { const sel = await d.run(fn, ...args); if (!sel) return ''; await d.click(sel); return sel; }
async function discard(d) { if (await tap(d, 'markDismiss')) { await pause(900, 1600); await tap(d, 'markDiscard'); await pause(700, 1200); } }

const NEXT = '^(التالي|Next|متابعة|Continue|مراجعة|Review|مراجعة طلبك|Review your application)$';
const SUBMIT = '^(إرسال الطلب|Submit application|إرسال|Submit)$';

async function easyApply(d, job, ctx) {
  await tap(d, 'markApply'); await pause(2500, 4000);
  let st = await d.run('dialogState');
  if (!st.open) return { status: 'error', reason: 'ما فتحت نافذة التقديم السهل' };
  let lastHeading = ''; let same = 0; let sentCv = false;
  for (let step = 0; step < 12; step++) {
    st = await d.run('dialogState');
    if (!st.open) return { status: 'error', reason: 'انقفلت نافذة التقديم' };
    if (st.sent) { await tap(d, 'markDismiss'); return { status: 'applied', method: 'LinkedIn Easy Apply' }; }
    // Always the CV chosen in the app: LinkedIn remembers older files and would pick one by itself.
    if (st.hasFile && ctx.cvPath && !sentCv) {
      const file = ctx.cvFor ? await ctx.cvFor(job) : ctx.cvPath; const own = String((ctx.profile || {}).cvName || '').trim();
      if (file !== ctx.cvPath || !st.resumeChosen || !own || !st.files.includes(own)) { sentCv = !!(await d.setFile(`#${st.id} input[type=file]`, file)); if (sentCv) await pause(2500, 4000); } else sentCv = true;
    }
    const { fields } = await F.scan(d, `#${st.id}`);
    const { answers, missing } = await F.resolve(fields, ctx.profile, ctx.aiKeys, job, ctx.note);
    if (ctx.trace) ctx.trace.push({ step: step + 1, heading: st.heading, fields: fields.map(f => f.label).slice(0, 12), answered: answers.length, missing });
    if (answers.length) { await F.fill(d, answers); await pause(600, 1200); }
    if (missing.length) { await discard(d); return { status: 'needs_action', action: 'open', reason: 'أسئلة تحتاجك: ' + missing.slice(0, 3).join(' · ') }; }
    // submit if available, else next/review
    if (ctx.dryRun && st.buttons.some(b => new RegExp(SUBMIT, 'i').test(b))) { await discard(d); return { status: 'dry', reason: 'جاهز للإرسال (تجربة)' }; }
    await pause(1200, 3500);                                  // look over the step like a person
    const clicked = (!ctx.dryRun && (await tap(d, 'markDialogBtn', SUBMIT))) || (await tap(d, 'markDialogBtn', NEXT)); // a test run never presses Submit
    if (!clicked) { await discard(d); return { status: 'needs_action', action: 'open', reason: 'ما لقيت زر التالي/الإرسال' }; }
    await pause(2000, 3200);
    const after = await d.run('dialogState');
    if (after.open && after.err) {
      same++; if (same >= 2) { await discard(d); return { status: 'needs_action', action: 'open', reason: 'النموذج طلب شي ما قدرت أعبيه: ' + after.err.slice(0, 120) }; }
    } else same = 0;
    if (after.heading === lastHeading && after.open && !after.sent && step > 8) break;
    lastHeading = after.heading;
  }
  await discard(d);
  return { status: 'needs_action', action: 'open', reason: 'التقديم طويل، كمّله بنفسك' };
}

// Opens an ad whose title is only close to the user's titles and brings back what it asks for. Never applies.
async function read(d, job) {
  await d.load(job.url, 3500); await pause(2000, 4000); await d.scroll(rnd(300, 900)); await pause(2500, 6000);
  const i = await d.run('readJobPage'); return i ? { text: i.desc || '', closed: i.closed, applied: i.applied } : null;
}
async function apply(d, job, ctx) {
  await d.load(job.url, 3500);
  await pause(2000, 4000); await d.scroll(rnd(300, 900)); await pause(3000, 9000); await d.scroll(-rnd(300, 900)); await pause(1000, 2500);
  const info = await d.run('readJobPage').catch(() => null);
  if (!info) return { status: 'error', reason: 'ما فتحت صفحة الوظيفة' };
  if (info.closed) return { status: 'skipped', reason: 'الوظيفة ما عاد تستقبل' };
  if (info.applied) return { status: 'applied', method: 'LinkedIn (سابقاً)', reason: 'مقدّم عليها من قبل' };
  job.text = info.desc || job.text;
  const ev = ctx.evaluate(job);
  if (!ev.ok) return { status: 'skipped', reason: ev.reason };
  if (info.easy) { if (ctx.easyApply === false) return { status: 'needs_action', action: 'open', reason: 'Easy Apply مقفل في الإعدادات' }; return easyApply(d, job, ctx); }
  if (info.ext) {
    if (!ctx.external) return { status: 'needs_action', action: 'open', reason: 'التقديم من موقع الشركة (مقفل في الإعدادات)' };
    if (info.extUrl) await d.load(info.extUrl, 5000);
    else { await tap(d, 'markApply'); await pause(4000, 6000); }
    const u = (await d.url());
    if (/linkedin\.com/.test(u)) return { status: 'needs_action', action: 'open', reason: 'زر التقديم ما فتح موقع الشركة' };
    const r = await ext.applyHere(d, job, ctx);
    return { ...r, extUrl: u };
  }
  return { status: 'needs_action', action: 'open', reason: 'ما لقيت زر تقديم' };
}

// ---------- 3) hiring posts ----------
function readPosts() {
  const clean = (s) => String(s || '').replace(/[\u200e\u200f\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  document.querySelectorAll('button').forEach(b => { if (/^(…المزيد|المزيد|…more|see more|…see more)$/i.test(clean(b.innerText))) b.click(); });
  const items = [...document.querySelectorAll('main [role=listitem], main li, main [data-urn*="activity"]')].filter(e => e.innerText.length > 120);
  const seen = new Set();
  return items.map(e => {
    const t = clean(e.innerText);
    const a = e.querySelector('a[href*="/feed/update/"], a[href*="/posts/"]');
    return { text: t.slice(0, 3000), url: a ? a.href.split('?')[0] : '' };
  }).filter(p => !seen.has(p.text.slice(0, 200)) && seen.add(p.text.slice(0, 200))).slice(0, 60);
}
function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }

async function posts(d, profile, log, { stopped = () => false, step = () => {} } = {}) {
  const out = [];
  const kw = []; const city = (profile.cities || [])[0] || '';
  for (const t of profile.titles.slice(0, 8)) kw.push(/[a-z]/i.test(t) ? `hiring ${t}` : `مطلوب ${t}`);
  for (const t of profile.titles.slice(0, 4)) kw.push(/[a-z]/i.test(t) ? `${t} ${EN_CITY[city] || 'Saudi'}` : `${t} ${city}`.trim());
  const had = new Set();
  for (const q of kw) {
    if (stopped()) break;
    step(`أقرأ منشورات التوظيف: ${q}`);
    try {
      await d.load(`${BASE}/search/results/content/?keywords=${encodeURIComponent(q)}&sortBy=%22date_posted%22`, 4500);
      const got = new Map(); let still = 0;
      for (let i = 0; i < 8 && still < 2; i++) {
        const before = got.size;
        for (const p of (await d.run('readPosts')) || []) { const k = p.text.slice(0, 200); if (!got.has(k) || got.get(k).text.length < p.text.length) got.set(k, p); }
        still = got.size === before ? still + 1 : 0;
        await d.scroll(rnd(1200, 2600)); await pause(1800, 3500);
      }
      for (const p of got.values()) {
        const key = p.text.slice(0, 200); if (had.has(key)) continue; had.add(key);
        const emails = extractEmails(p.text);
        const first = p.text.split(/[.!؟?\n•|]/).find(x => /(مطلوب|hiring|vacanc|وظيف|نبحث|looking for)/i.test(x)) || p.text.slice(0, 90);
        out.push({ id: 'lp:' + hash(p.text.slice(0, 400)), titleOnly: true, source: 'LinkedIn منشور', title: first.replace(/^(متابعة|Follow|\+ متابعة)\s*/, '').slice(0, 110), company: '', city: '', url: p.url || `${BASE}/search/results/content/?keywords=${encodeURIComponent(q)}`, text: p.text, posted: '', emails, applyType: emails.length ? 'email' : 'post' });
      }
    } catch (e) { if (e.message === 'LI_CHALLENGE') throw e; log('LinkedIn منشورات: ' + e.message); }
    await pause(6000, 14000);
  }
  return out;
}

// ---------- 4) connect with recruiters ----------
function connectButtons() {
  return [...document.querySelectorAll('main button, main a')].filter(b => /(توجيه الدعوة لـ|Invite .* to connect)/i.test(b.getAttribute('aria-label') || '')).length;
}

// Who is worth adding: hiring people first, then managers of the user's own field.
const HR_RE = '(talent|recruit|human resources|\\bhr\\b|\\bhrbp\\b|people (operations|partner)|hiring|staffing|headhunt|استقطاب|توظيف|موارد (ال)?بشرية)';
const BOSS_RE = '(manager|director|head of|\\blead\\b|owner|founder|chief|\\bceo\\b|\\bcoo\\b|general manager|مدير|رئيس|مؤسس)';
const SEEKER_RE = '(open to work|seeking|looking for (a |new |an )?(job|opportunit|role)|job seeker|fresh graduate|student|باحث(ة)? عن|أبحث عن (عمل|وظيفة|فرصة)|طالب)';
// Marks the next person on the page that fits; people already looked at are skipped.
function markPerson(want, skip, blocked) {
  const clean = (s) => String(s || '').replace(/[\u200e\u200f\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim(); document.querySelectorAll('[data-musaed-btn]').forEach(e => e.removeAttribute('data-musaed-btn'));
  const W = new RegExp(want, 'i'), S = new RegExp(skip, 'i'); const bl = (blocked || []).map(x => clean(x).toLowerCase()).filter(x => x.length > 2);
  for (const b of document.querySelectorAll('main button, main a')) {
    const l = clean(b.getAttribute('aria-label')); if (!/(توجيه الدعوة لـ|Invite .* to connect)/i.test(l) || b.hasAttribute('data-musaed-seen')) continue; b.setAttribute('data-musaed-seen', '1');
    const card = b.closest('li, [role=listitem]'); const name = l.replace(/^(توجيه الدعوة لـ|Invite)\s*/i, '').replace(/\s*(للتواصل|to connect)$/i, '').trim(); const t = clean((card || b.parentElement.parentElement || b).innerText).replace(name, ' ');
    if (!W.test(t) || S.test(t) || bl.some(x => t.toLowerCase().includes(x))) continue; b.setAttribute('data-musaed-btn', '1'); return { sel: '[data-musaed-btn="1"]', name, about: t.slice(0, 140) };
  }
  return null;
}
function inviteLimit() { return /(weekly invitation limit|reached the .{0,20}limit|الحد الأسبوعي|بلغت الحد|وصلت إلى الحد)/i.test(document.querySelector('dialog[open], [role=dialog]')?.innerText || ''); }

function peopleQueries(profile) {
  const city = EN_CITY[(profile.cities || [])[0]] || 'Saudi Arabia'; const t = (profile.titles || []).filter(x => /[a-z]/i.test(x)); const field = [...new Set(t.map(x => x.replace(/\b(senior|junior|engineer|specialist|representative|officer|coordinator|assistant|supervisor|manager|technician|inspector|site)\b/gi, '').replace(/\s+/g, ' ').trim()).filter(x => x.length > 2))][0] || t[0] || '';
  const q = [[`talent acquisition ${city}`, HR_RE], [`recruiter ${field} ${city}`.replace(/\s+/g, ' '), HR_RE], ...(field ? [[`${field} manager ${city}`, BOSS_RE]] : []), [`HR manager ${city}`, HR_RE], [`مسؤول توظيف ${(profile.cities || [])[0] || ''}`.trim(), HR_RE], [`recruitment specialist ${city}`, HR_RE]];
  const day = Math.floor(Date.now() / 864e5) % q.length; return [...q.slice(day), ...q.slice(0, day)].slice(0, 4);       // different people every round
}

async function connectRecruiters(d, profile, limit, log) {
  const done = [];
  for (const [q, want] of peopleQueries(profile)) {
    if (done.length >= limit) break;
    try {
      await d.load(`${BASE}/search/results/people/?keywords=${encodeURIComponent(q)}&network=%5B%22S%22%2C%22O%22%5D`, 4500); await d.scroll(rnd(300, 900)); await pause();
      const most = done.length + Math.ceil(limit / 2);                                    // a mix, not one search only
      for (let i = 0; i < 12 && done.length < Math.min(limit, most); i++) {
        const m = await d.run('markPerson', want, SEEKER_RE, profile.blocked || []); if (!m) break;
        await d.click(m.sel); await pause(1500, 3000); if (await d.run('inviteLimit')) { log('LinkedIn: وصلت حد الدعوات الأسبوعي، بأكمل الأسبوع الجاي'); return done; }
        await tap(d, 'markNoNote');
        done.push(m.name); await pause(20000, 60000);          // invitations far apart, like a person
      }
    } catch (e) { if (e.message === 'LI_CHALLENGE') throw e; log('LinkedIn ريكروترز: ' + e.message); }
  }
  return done;
}

// Recruiters who accepted lately get one short, polite hello. Only when the user turned it on.
function readNewContacts(want) {
  const clean = (s) => String(s || '').replace(/[\u200e\u200f\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim(); const W = new RegExp(want, 'i');
  return [...document.querySelectorAll('main a[href*="/messaging/compose"]')].slice(0, 40).map(a => { let c = a; for (let i = 0; i < 10 && c.parentElement && !c.querySelector('a[href*="/in/"]'); i++) c = c.parentElement; const p = c.querySelector('a[href*="/in/"]'); const name = clean((a.getAttribute('aria-label') || '').replace(/^(إرسال رسالة إلى|Message|Send a message to)\s*/i, '').replace(/^.*?إلى\s*/, '')); return { href: a.href, id: p ? new URL(p.href).pathname : '', name, text: clean(c.innerText).replace(name, ' ').slice(0, 200) }; }).filter(x => x.id && W.test(x.text));
}
function threadHasMessages() { return document.querySelectorAll('.msg-s-event-listitem__body, .msg-s-message-list__event p').length > 0; }
async function greet(d, profile, limit, greeted, text, log) {
  const done = []; const list = []; await d.load(`${BASE}/mynetwork/invite-connect/connections/`, 5000);
  for (const c of await d.run('readNewContacts', HR_RE)) if (!greeted[c.id] && !(profile.blocked || []).some(b => b.length > 2 && c.text.toLowerCase().includes(b.toLowerCase()))) list.push(c);
  for (const c of list.slice(0, limit)) {
    try {
      if (!/^https:\/\/www\.linkedin\.com\/messaging\/compose\//.test(c.href)) continue; await d.load(c.href, 5000);
      if (await d.run('threadHasMessages')) { done.push({ ...c, sent: false }); continue; }               // already talking: leave it to the user
      const box = await d.run('markMsgBox'); if (!box) continue; await d.type(box, text(c)); await pause(1500, 3000); if (!(await tap(d, 'markSend'))) continue; done.push({ ...c, sent: true }); await pause(30000, 70000);
    } catch (e) { if (e.message === 'LI_CHALLENGE') throw e; log('LinkedIn رسالة: ' + e.message); }
  }
  return done;
}

// ---------- 5) LinkedIn inbox ----------
function readInbox() {
  const clean = (s) => String(s || '').replace(/[\u200e\u200f\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  return [...document.querySelectorAll('li.msg-conversation-listitem, li[class*="msg-conversation-listitem"]')].map(li => {
    const unread = !!li.querySelector('[class*="--unread"], .msg-conversation-card__unread-count, [class*="unread"]');
    const a = li.querySelector('a[href*="/messaging/thread/"]');
    const name = clean(li.querySelector('[class*="participant-names"], h3')?.innerText || '');
    const snippet = clean(li.querySelector('[class*="message-snippet"], p')?.innerText || '');
    const sponsored = /(Sponsored|مُموَّل|ممول|InMail ترويجي|Promoted)/i.test(li.innerText);
    return { unread, sponsored, url: a ? a.href.split('?')[0] : '', name, snippet };
  }).filter(x => x.url && x.unread && !x.sponsored).slice(0, 15);
}
function readThread() {
  const clean = (s) => String(s || '').replace(/[\u200e\u200f\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const msgs = [...document.querySelectorAll('.msg-s-event-listitem__body, .msg-s-message-list__event p')].map(e => clean(e.innerText)).filter(Boolean);
  return msgs.slice(-6).join('\n');
}

async function inbox(d, log) {
  try {
    await d.load(BASE + '/messaging/', 4500);
    const list = await d.run('readInbox');
    const out = [];
    for (const c of list.filter(c => isThreadUrl(c.url)).slice(0, 8)) {
      await d.load(c.url, 3000);
      const thread = await d.run('readThread').catch(() => c.snippet);
      out.push({ ...c, thread: thread || c.snippet });
    }
    return out;
  } catch (e) { if (e.message === 'LI_CHALLENGE') throw e; log('LinkedIn رسائل: ' + e.message); return []; }
}

async function sendMessage(d, threadUrl, text) {
  if (!isThreadUrl(threadUrl)) throw new Error('رابط المحادثة غير صالح');
  await d.load(threadUrl, 3500);
  const box = await d.run('markMsgBox'); if (!box) throw new Error('ما لقيت خانة الرسالة');
  await d.type(box, text);
  await pause(1500, 3000);
  if (!(await tap(d, 'markSend'))) throw new Error('ما قدرت أضغط إرسال');
  await pause(1500, 2500);
  return true;
}

module.exports = { PART, BASE, makeWin, isLoggedIn, searchJobs, searchJobsChrome, read, apply, posts, connectRecruiters, peopleQueries, greet, inbox, sendMessage };

module.exports.PAGE = { readJobCards, scrollJobList, liCheck, scrollDown, readJobPage, dialogState, readPosts, connectButtons, markPerson, inviteLimit, readNewContacts, threadHasMessages, readInbox, readThread, markApply, markDialogBtn, markDismiss, markDiscard, markConnect, markNoNote, markMsgBox, markSend };
