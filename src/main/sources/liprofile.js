'use strict';
// "Set up my LinkedIn": read the profile, suggest improvements, and — only for the
// items the user approved in the app — apply them in the user's own Chrome
// (headline, about, skills, profile photo, cover image), with human-like input.

const B = require('../browser');
const BASE = 'https://www.linkedin.com';
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a));
const pause = (a = 1200, b = 2600) => B.sleep(rnd(a, b));

// ---------- page steps ----------
function readEditField(label) {
  const clean = (s) => String(s || '').replace(/[\u200e\u200f\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const d = document.querySelector('dialog[open], [role=dialog]'); if (!d) return null;
  const rx = new RegExp(label, 'i');
  const e = [...d.querySelectorAll('[contenteditable=true], input, textarea')].find(x => rx.test(x.getAttribute('aria-label') || x.labels?.[0]?.innerText || ''));
  if (!e) return null;
  return clean(e.isContentEditable ? e.innerText : e.value);
}
function markEditField(label) {
  const d = document.querySelector('dialog[open], [role=dialog]'); if (!d) return '';
  const rx = new RegExp(label, 'i');
  const e = [...d.querySelectorAll('[contenteditable=true], input, textarea')].find(x => rx.test(x.getAttribute('aria-label') || x.labels?.[0]?.innerText || ''));
  if (!e) return ''; e.setAttribute('data-musaed-field', '1'); return '[data-musaed-field="1"]';
}
function readSkills() {
  const out = new Set();
  for (const a of document.querySelectorAll('a[aria-label], button[aria-label]')) {
    const l = (a.getAttribute('aria-label') || '').replace(/[\u200e\u200f]/g, '');
    let m = l.match(/^Edit (.+) skill$/i) || l.match(/^تعديل مهارة (.+)$/) || l.match(/^تعديل (.+)$/);
    if (m && /skills\/edit\/forms\/\d+/.test(a.getAttribute('href') || '')) out.add(m[1].trim());
  }
  return [...out];
}
function profileFlags() {
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const pb = [...document.querySelectorAll('button, a')].find(x => /^(Profile photo|صورة الملف الشخصي)$/i.test(x.getAttribute('aria-label') || ''));
  const img = pb?.querySelector('img');
  const hasPhoto = !!img && !/ghost|data:image\/gif/i.test(img.src || '');
  const bgImg = document.querySelector('img[id*="background"], .profile-background-image img, [class*="background"] img');
  const t = clean(document.querySelector('main')?.innerText || '').slice(0, 3000);
  const openToWork = /(Open to work|منفتح على العمل|متاح للعمل)/i.test(t);
  const otwEveryone = /(Open to work · Everyone|Everyone on LinkedIn|الجميع على LinkedIn)/i.test(t);
  return { hasPhoto, hasBanner: !!bgImg && !/default|static/i.test(bgImg.src || ''), openToWork, otwEveryone, slug: (location.pathname.match(/^\/in\/([^/]+)/) || [])[1] || '' };
}
function markPhotoButton() {
  const b = [...document.querySelectorAll('button, a')].find(x => /^(Profile photo|صورة الملف الشخصي)$/i.test(x.getAttribute('aria-label') || ''));
  if (!b) return ''; b.setAttribute('data-musaed-btn', 'photo'); return '[data-musaed-btn="photo"]';
}
function markBannerButton() {
  const b = [...document.querySelectorAll('button, a')].find(x => /(تحرير صورة الخلفية|background photo|cover image|Edit background)/i.test(x.getAttribute('aria-label') || ''));
  if (!b) return ''; b.setAttribute('data-musaed-btn', 'banner'); return '[data-musaed-btn="banner"]';
}
function markAnyBtn(re) {
  document.querySelectorAll('[data-musaed-any]').forEach(e => e.removeAttribute('data-musaed-any'));
  const rx = new RegExp(re, 'i');
  const scope = document.querySelector('dialog[open], [role=dialog]') || document;
  const vis = (e) => !!(e.offsetParent || e.getClientRects().length);
  const b = [...scope.querySelectorAll('button, a, label[role=button], [role=menuitem]')].filter(vis).find(x => rx.test(String(x.innerText || x.getAttribute('aria-label') || '').replace(/[\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim()));
  if (!b) return ''; b.setAttribute('data-musaed-any', '1'); return '[data-musaed-any="1"]';
}
function markOption(text) {
  document.querySelectorAll('[data-musaed-opt]').forEach(e => e.removeAttribute('data-musaed-opt'));
  const n = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const opts = [...document.querySelectorAll('[role=option], [role=listbox] li')].filter(o => o.offsetParent);
  const o = opts.find(o => n(o.innerText) === n(text)) || opts.find(o => n(o.innerText).startsWith(n(text))) || opts[0];
  if (!o) return ''; o.setAttribute('data-musaed-opt', '1'); return '[data-musaed-opt="1"]';
}
function dialogOpen() { return !!document.querySelector('dialog[open], [role=dialog][aria-modal=true]'); }

// Entries of one profile section (experience, education, languages, certifications).
function readEntries(kind) {
  const clean = (s) => String(s || '').replace(/[\u200e\u200f\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const out = {}; const rx = new RegExp('/details/' + kind + '/edit/forms/(\\d+)');
  for (const a of document.querySelectorAll('main a[href*="/edit/forms/"]')) {
    const id = (a.getAttribute('href').match(rx) || [])[1]; if (!id) continue;
    let box = a; for (let i = 0; i < 10 && box.parentElement; i++) { const up = box.parentElement; const other = [...up.querySelectorAll('a[href*="/edit/forms/"]')].some(x => { const m = x.getAttribute('href').match(rx); return m && m[1] !== id; }); if (other || up.tagName === 'MAIN' || /\/edit\/forms\/new/.test([...up.querySelectorAll('a')].map(x => x.getAttribute('href') || '').join(' '))) break; box = up; }
    const t = clean(box.innerText).slice(0, 2500); if (!out[id] || t.length > out[id].length) out[id] = t;
  }
  return Object.entries(out).map(([id, text]) => ({ id, text }));
}
// The n-th text box of the open form.
function markFormInput(n) {
  const d = document.querySelector('dialog[open], [role=dialog]'); if (!d) return '';
  document.querySelectorAll('[data-musaed-in]').forEach(e => e.removeAttribute('data-musaed-in'));
  const e = [...d.querySelectorAll('input[type=text], input:not([type])')].filter(x => x.offsetParent || x.getClientRects().length)[n]; if (!e) return '';
  e.setAttribute('data-musaed-in', '1'); return '[data-musaed-in="1"]';
}
function formValues() {
  const d = document.querySelector('dialog[open], [role=dialog]'); if (!d) return null; const e = d.querySelector('[contenteditable=true]');
  return { inputs: [...d.querySelectorAll('input[type=text], input:not([type])')].map(x => x.value), text: e ? e.innerText.trim() : '', hasText: !!e };
}
// Month and year lists are found by what they contain, so any site language works.
function setFormDate(which, month, year) {
  const d = document.querySelector('dialog[open], [role=dialog]'); if (!d) return false; const S = [...d.querySelectorAll('select')];
  const vals = (s) => [...s.options].map(o => o.value).filter(Boolean); const set = (s, v) => { if (!s || !vals(s).includes(String(v))) return false; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, String(v)); s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); return true; };
  const months = S.filter(s => vals(s).length === 12 && vals(s).every(v => /^\d{1,2}$/.test(v))); const years = S.filter(s => vals(s).length && vals(s).every(v => /^(19|20)\d{2}$/.test(v)));
  if (month) set(months[which], month); return set(years[which], year);
}
function setFormOption(re) {
  const d = document.querySelector('dialog[open], [role=dialog]'); if (!d) return false; const rx = new RegExp(re, 'i');
  for (const s of d.querySelectorAll('select')) { const o = [...s.options].find(x => rx.test(x.value)); if (!o) continue; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, o.value); s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); return true; }
  return false;
}
// "I currently work here": returns the box to press when it must change.
function markCurrentBox(on) {
  const d = document.querySelector('dialog[open], [role=dialog]'); if (!d) return ''; const near = (e) => { let c = e; for (let i = 0; i < 4 && c; i++) { const t = (c.getAttribute?.('aria-label') || '') + ' ' + (c.innerText || ''); if (t.trim()) return t; c = c.parentElement; } return ''; };
  const e = [...d.querySelectorAll('input[type=checkbox]')].find(x => /(currently work|current(ly)? .{0,12}(role|position)|أعمل هنا|أعمل حالي)/i.test(near(x)) && !/(End current|إنهاء)/i.test(near(x))); if (!e) return 'none'; if (e.checked === !!on) return 'ok';
  document.querySelectorAll('[data-musaed-cb]').forEach(x => x.removeAttribute('data-musaed-cb')); const t = e.offsetParent && e.getBoundingClientRect().width > 4 ? e : (e.labels?.[0] || e.parentElement); t.setAttribute('data-musaed-cb', '1'); return '[data-musaed-cb="1"]';
}
function markSameOption(text) {
  document.querySelectorAll('[data-musaed-opt]').forEach(e => e.removeAttribute('data-musaed-opt')); const n = (s) => String(s || '').toLowerCase().replace(/[\u200e\u200f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); const w = n(text);
  const o = [...document.querySelectorAll('[role=option]')].filter(x => x.offsetParent).find(x => { const l = n(String(x.innerText).split('\n')[0]); return l === w; });
  if (!o) return ''; o.setAttribute('data-musaed-opt', '1'); return '[data-musaed-opt="1"]';
}
function formError() { const d = document.querySelector('dialog[open], [role=dialog]'); return d ? [...d.querySelectorAll('[role=alert], [id*="error" i], [class*="error" i]')].map(e => (e.innerText || '').trim()).filter(Boolean).join(' ').slice(0, 160) : ''; }
function profileExtra() {
  const t = (document.querySelector('main')?.innerText || '').replace(/[\u200e\u200f\u2066-\u2069]/g, '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\s+/g, ' ').slice(0, 4000);
  const m = t.match(/(\d[\d,.]*)\s*\+?\s*(?:connections|من الزملاء|زميل|زملاء)/i) || t.match(/\+\s*(\d[\d,.]*)\s*(?:من الزملاء)/); return { connections: m ? Number(m[1].replace(/[^\d]/g, '')) : null };
}

const PAGE = { readEntries, markFormInput, formValues, setFormDate, setFormOption, markCurrentBox, markSameOption, formError, profileExtra, readEditField, markEditField, readSkills, profileFlags, markPhotoButton, markBannerButton, markAnyBtn, markOption, dialogOpen };

// ---------- flows ----------
async function tapMark(d, fn, ...a) { const s = await d.run(fn, ...a); if (!s) return false; await d.click(s); return true; }

async function slugOf(d) {
  await d.load(BASE + '/in/me/', 4500);
  const f = await d.run('profileFlags');
  if (!f.slug) throw new Error('ما قدرت أفتح بروفايلك');
  return f;
}

async function read(d) {
  const flags = await slugOf(d);
  const s = flags.slug;
  await d.load(`${BASE}/in/${s}/edit/intro/`, 4500);
  const headline = await d.run('readEditField', '^(Headline|العنوان)');
  await d.load(`${BASE}/in/${s}/edit/forms/summary/new/`, 4500);
  const about = await d.run('readEditField', '^(About|نبذة)');
  await d.load(`${BASE}/in/${s}/details/skills/`, 4500);
  await d.scroll(1500); await pause();
  const skills = await d.run('readSkills');
  const sec = {}; for (const k of ['experience', 'education', 'languages', 'certifications']) { await d.load(`${BASE}/in/${s}/details/${k}/`, 4000); sec[k] = await d.run('readEntries', k); await pause(900, 2000); }
  await d.load(`${BASE}/in/${s}/`, 3500); const more = await d.run('profileExtra').catch(() => ({}));
  return { ...flags, ...sec, connections: more.connections ?? null, headline: headline || '', about: about || '', skills };
}

// ---------- comparing the profile with the CV ----------
const AR = /[\u0600-\u06ff]/;
const nz = (v) => String(v || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const GEN = new Set('company co ltd group the for and of saudi est establishment limited trading contracting university college unit department'.split(' '));
const key = (v) => nz(v).split(' ').filter(w => w.length > 2 && !GEN.has(w));
const inside = (entry, name) => { const k = key(name); const t = ` ${nz(entry)} `; if (!k.length) return !!nz(name) && t.includes(` ${nz(name)} `); const hit = k.filter(w => t.includes(` ${w} `)).length; return hit >= Math.max(1, Math.ceil(k.length * 0.6)); };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function monthYear(v) { const t = String(v || '').toLowerCase(); if (/present|current|now/.test(t)) return { now: true }; const y = (t.match(/(19|20)\d{2}/) || [])[0]; let m = MONTHS.findIndex(x => new RegExp('\\b' + x).test(t)) + 1; if (!m) { const n = t.match(/\b(\d{1,2})[/.]/); if (n && +n[1] <= 12) m = +n[1]; } return { month: m || 0, year: y || '' }; }

// What the CV has and the profile does not. Only complete, English, real entries.
function missing(cur, cv) {
  const out = { experience: [], describe: [], education: [], languages: [], certifications: [] }; if (!cv) return out;
  for (const e of cv.experience || []) {
    if (!e.role || !e.company || AR.test(e.role + e.company)) continue; const text = (e.bullets || []).filter(b => b && !AR.test(b)).map(b => '• ' + b).join('\n').slice(0, 1900); const f = monthYear(e.from), t = monthYear(e.to || 'present');
    const same = (cur.experience || []).filter(x => inside(x.text, e.company)); const hit = same.find(x => nz(x.text).includes(nz(e.role))) || same[0];
    if (hit) { if (text && hit.text.length < 170 && !out.describe.some(x => x.id === hit.id)) out.describe.push({ id: hit.id, role: e.role, company: e.company, text }); continue; }
    if (f.year && (t.now || t.year)) out.experience.push({ role: e.role, company: e.company, place: AR.test(e.place || '') ? '' : e.place || '', from: e.from, to: t.now ? 'Present' : e.to, text });
  }
  for (const e of cv.education || []) if (e.school && e.degree && !AR.test(e.school + e.degree) && !(cur.education || []).some(x => inside(x.text, e.school))) out.education.push({ school: e.school, degree: e.degree, field: (e.degree.match(/\bin ([A-Z].+)$/) || [])[1] || '', year: (String(e.year).match(/(19|20)\d{2}/) || [''])[0] });
  for (const l of cv.languages || []) { const m = String(l).match(/^\s*([A-Za-z]+)\s*[:–\-(\s]*\s*(.*?)\)?\s*$/); if (!m || !/^(arabic|english|french|spanish|german|urdu|hindi|turkish|chinese|japanese|korean|italian|filipino|tagalog|persian|russian)$/i.test(m[1]) || (cur.languages || []).some(x => new RegExp(m[1], 'i').test(x.text) || /arabic/i.test(m[1]) && /العربية/.test(x.text) || /english/i.test(m[1]) && /الإنجليزية/.test(x.text))) continue;
    const v = m[2]; const level = /native|mother|bilingual/i.test(v) ? 'NATIVE' : /fluent|full|excellent/i.test(v) ? 'FULL_PROFESSIONAL' : /very good|professional|advanced|upper/i.test(v) ? 'PROFESSIONAL_WORKING' : /good|intermediate|conversational|limited|working/i.test(v) ? 'LIMITED_WORKING' : /basic|beginner|elementary|weak/i.test(v) ? 'ELEMENTARY' : ''; out.languages.push({ name: m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(), level }); }
  for (const c of cv.certs || []) { const m = String(c).match(/^(.{4,90}?)\s+[–—|-]\s+([^\d(|]{3,80}?)(?:\s*[(|,].*)?$/); if (!m || AR.test(c)) continue; if (!(cur.certifications || []).some(x => inside(x.text, m[1]))) out.certifications.push({ name: m[1].trim(), issuer: m[2].trim() }); }
  return out;
}

// Rule-based report (works without AI): a score, what is wrong, why, and who fixes it.
function audit(cur, profile, cv, miss) {
  const items = []; miss = miss || missing(cur, cv);
  const t = (profile.titles || []).find(x => /[a-z]/i.test(x)) || profile.titles?.[0] || ''; const head = nz(cur.headline); const about = cur.about || '';
  const add = (w, ok, title, tip, o = {}) => items.push({ w, ok: !!ok, title, tip, ...o });
  add(12, cur.hasPhoto, 'صورة شخصية', 'أول شي يشوفه الريكروتر. جهّزها من تحت: وجه واضح، خلفية سادة، لبس رسمي.');
  add(6, cur.hasBanner, 'صورة غلاف', 'غلاف فيه مسماك ومهاراتك يعطي انطباع احترافي من أول ثانية. جاهز لك تحت.');
  add(14, head && nz(t).split(' ').filter(w => w.length > 2).every(w => head.includes(w)), 'العنوان فيه المسمى اللي تبيه', `الريكروتر يبحث بالمسمى. خل «${t}» أول العنوان، وبعده أهم مهاراتك ومدينتك.`);
  add(5, !cur.headline || !AR.test(cur.headline), 'العنوان بالإنجليزي', 'أغلب بحث الريكروترز في السعودية بالإنجليزي.');
  add(12, about.length >= 500, 'نبذة كافية (500 حرف أو أكثر)', about ? `نبذتك الحين ${about.length} حرف. جهّزت لك وحدة أقوى تحت.` : 'النبذة فاضية. جهّزت لك وحدة من سيرتك تحت.');
  add(4, /@|\+?\d{9,}/.test(about), 'طريقة التواصل داخل النبذة', 'حط إيميلك آخر النبذة عشان الريكروتر يوصلك بدون ما يضيفك.');
  add(14, (cur.experience || []).length > 0 && !miss.experience.length, 'كل خبراتك موجودة', miss.experience.length ? 'ناقص من سيرتك: ' + miss.experience.map(e => `${e.role} في ${e.company}`).join('، ') : 'ضيف خبراتك. الحساب بدون خبرات ما يطلع في البحث.');
  add(8, (cur.experience || []).length > 0 && !miss.describe.length, 'كل خبرة تحتها مهامها', miss.describe.length ? 'بدون وصف: ' + miss.describe.map(e => `${e.role} في ${e.company}`).join('، ') : 'اكتب تحت كل خبرة وش سويت.');
  add(7, (cur.education || []).length > 0, 'التعليم', 'كثير من الإعلانات تشترط الشهادة، والريكروتر يفلتر عليها.');
  add(8, (cur.skills || []).length >= 10, 'عشر مهارات أو أكثر', `عندك الحين ${(cur.skills || []).length}. المهارات تدخل في نتائج بحث الريكروترز.`);
  add(3, (cur.languages || []).length > 0, 'اللغات', 'ضيف العربي والإنجليزي ومستواك فيها.');
  add(7, cur.openToWork, '«Open to Work» مفعّلة', 'تطلّعك للريكروترز اللي يبحثون عن أحد متاح. فعّلها واختر «Recruiters only» إذا أنت موظف.', { manual: true, link: 'li_profile' });
  if (cur.openToWork && cur.otwEveryone && profile.facts?.employed) add(4, false, '«Open to Work» ظاهرة للكل وأنت موظف', 'مديرك الحالي يقدر يشوفها. حوّلها إلى «Recruiters only» من بروفايلك.', { manual: true, link: 'li_profile' });
  add(2, !/[a-z]+-[0-9a-f]{6,}$|\d{5,}$|%/i.test(cur.slug || ''), 'رابط حسابك مرتب', 'رابطك فيه أرقام عشوائية. غيّره لاسمك من صفحة إعدادات الرابط.', { manual: true, link: 'li_url' });
  if (cur.connections != null) add(4, cur.connections >= 300, 'شبكة علاقات قوية (300 أو أكثر)', `عندك ${cur.connections}. خل «تواصل مع الريكروترز» شغّال، البرنامج يضيف ناس مهمين كل جولة.`);
  const old = (cur.experience || []).filter(x => cv && (cv.experience || []).length && !(cv.experience || []).some(e => inside(x.text, e.company)));
  if (old.length) add(3, false, 'خبرات في لينكدإن مو في سيرتك', 'الريكروتر يقارن الاثنين: ' + old.slice(0, 3).map(x => x.text.slice(0, 50)).join('، ') + '. وحّدها.', { manual: true });
  const all = items.reduce((n, x) => n + x.w, 0); const got = items.filter(x => x.ok).reduce((n, x) => n + x.w, 0);
  items.sort((a, b) => (a.ok - b.ok) || b.w - a.w); items.score = Math.round(100 * got / all); return items;
}

// Headline and About written from the CV, no AI needed.
function plan(profile, cv, cur, city) {
  const en = (x) => x && !AR.test(x); const titles = (profile.titles || []).filter(en); const c = cv || {}; const skills = (c.skills || []).filter(en); const cap = (s) => s.replace(/(^|\s)[a-z]/g, m => m.toUpperCase());
  const main = cap(titles[0] || (en(c.title) && c.title.split('|')[0].trim()) || ''); const top = skills.filter(s => s.length < 32 && !nz(main).includes(nz(s))).slice(0, 3);
  let headline = [main, ...top, city].filter(Boolean).join(' | '); while (headline.length > 215 && top.length) { top.pop(); headline = [main, ...top, city].filter(Boolean).join(' | '); }
  const L = []; if (en(c.summary)) L.push(c.summary);
  const ex = (c.experience || []).filter(e => en(e.role) && en(e.company)).slice(0, 3); if (ex.length) L.push('Experience highlights:\n' + ex.map(e => { const b = (e.bullets || []).filter(en)[0]; return `• ${e.role}, ${e.company}${b ? ': ' + b.replace(/\.$/, '') : ''}`; }).join('\n'));
  if (skills.length) L.push('Core skills: ' + skills.slice(0, 12).join(' • '));
  if (L.length) L.push((profile.facts?.employed ? `Areas of interest: ${titles.slice(0, 3).map(cap).join(', ') || main}${city ? ', ' + city : ''}.` : `Open to ${titles.slice(0, 3).map(cap).join(', ') || main} opportunities${city ? ' in ' + city : ''}.`) + (profile.email ? `\nContact: ${profile.email}` : ''));
  return { headline, about: L.join('\n\n').slice(0, 2500) };
}

async function saveDialog(d) {
  await pause(800, 1600);
  if (!(await tapMark(d, 'markAnyBtn', '^(حفظ|Save)$'))) throw new Error('ما لقيت زر الحفظ');
  for (let i = 0; i < 10; i++) { await B.sleep(800); if (!(await d.run('dialogOpen'))) return true; }
  return true;
}

async function setHeadline(d, slug, text) {
  await d.load(`${BASE}/in/${slug}/edit/intro/`, 4500);
  const sel = await d.run('markEditField', '^(Headline|العنوان)'); if (!sel) throw new Error('ما لقيت خانة العنوان');
  await d.type(sel, text.slice(0, 220)); return saveDialog(d);
}
async function setAbout(d, slug, text) {
  await d.load(`${BASE}/in/${slug}/edit/forms/summary/new/`, 4500);
  const sel = await d.run('markEditField', '^(About|نبذة)'); if (!sel) throw new Error('ما لقيت خانة النبذة');
  await d.type(sel, text.slice(0, 2600)); return saveDialog(d);
}
async function addSkill(d, slug, skill) {
  await d.load(`${BASE}/in/${slug}/skills/edit/forms/new/`, 4500);
  const sel = await d.run('markEditField', '^(Skill|المهارة|مهارة)'); if (!sel) throw new Error('ما لقيت خانة المهارة');
  await d.type(sel, skill.slice(0, 80)); await pause(1500, 2500);
  await tapMark(d, 'markOption', skill); await pause(800, 1500);
  return saveDialog(d);
}
// Photo / banner: arms Chrome to answer the next file dialog with our file, then
// clicks the site's own upload button, then saves in the crop dialog.
async function setImage(d, slug, filePath, kind) {
  await d.load(`${BASE}/in/${slug}/`, 4000);
  if (!(await tapMark(d, kind === 'banner' ? 'markBannerButton' : 'markPhotoButton'))) throw new Error('ما لقيت زر الصورة');
  await pause(1500, 2500);
  await d.chooseFile(filePath);
  if (!(await tapMark(d, 'markAnyBtn', kind === 'banner' ? '^(Upload photo|رفع صورة|تحميل صورة|Change photo|تغيير الصورة|Upload|رفع)$' : '^(Update|تحديث|Add photo|إضافة صورة|Upload photo|رفع صورة|Change photo|تغيير)$'))) throw new Error('ما لقيت زر رفع الصورة');
  for (let i = 0; i < 12; i++) { await B.sleep(1000); if (await d.run('markAnyBtn', '^(Save photo|حفظ الصورة|Apply|تطبيق|Save|حفظ)$')) break; }
  await pause(1200, 2200);
  if (!(await tapMark(d, 'markAnyBtn', '^(Save photo|حفظ الصورة|Apply|تطبيق|Save|حفظ)$'))) throw new Error('ما لقيت زر حفظ الصورة');
  await pause(2500, 4000);
  return true;
}

// ---------- adding whole sections ----------
async function fillInput(d, n, text, pick) {
  const sel = await d.run('markFormInput', n); if (!sel) throw new Error('ما لقيت الخانة'); await d.type(sel, text); await pause(1500, 2600);
  if (pick) { const o = await d.run('markSameOption', text); if (o) { await d.click(o); await pause(600, 1200); } }
}
async function fillText(d, text) { const sel = (await d.run('markEditField', '^(Highlights|Description|الوصف|أبرز)')); if (!sel) return false; await d.type(sel, text); return true; }
async function saveForm(d) { await saveDialog(d); await pause(800, 1500); if (await d.run('dialogOpen')) throw new Error((await d.run('formError')) || 'لينكدإن ما قبل الحفظ'); return true; }
const has = (v, t) => (v || []).some(x => nz(x).includes(nz(t).slice(0, 20)));

async function addExperience(d, slug, e) {
  await d.load(`${BASE}/in/${slug}/details/experience/edit/forms/new/`, 5000); const f = monthYear(e.from), t = monthYear(e.to);
  const cb = await d.run('markCurrentBox', !!t.now); if (cb && cb !== 'ok' && cb !== 'none') { await d.click(cb); await pause(700, 1300); }
  await fillInput(d, 0, e.role); await fillInput(d, 1, e.company, true); if (e.place) await fillInput(d, 2, e.place, true);
  if (!(await d.run('setFormDate', 0, f.month, f.year))) throw new Error('ما قدرت أحط تاريخ البداية'); await pause(500, 900);
  if (!t.now && !(await d.run('setFormDate', 1, t.month, t.year))) throw new Error('ما قدرت أحط تاريخ النهاية'); await pause(500, 900);
  if (e.text) await fillText(d, e.text);
  const v = await d.run('formValues'); if (!v || !has(v.inputs, e.role)) throw new Error('الخانات ما تعبّت صح، ما حفظت شي'); return saveForm(d);
}
async function describe(d, slug, e) {
  await d.load(`${BASE}/in/${slug}/details/experience/edit/forms/${e.id}/`, 5000); const v = await d.run('formValues'); if (!v || !v.hasText) throw new Error('ما لقيت خانة الوصف');
  if (v.text.length > 60) return true;                            // something is already written there: never overwrite it
  await fillText(d, e.text); return saveForm(d);
}
async function addEducation(d, slug, e) {
  await d.load(`${BASE}/in/${slug}/details/education/edit/forms/new/`, 5000); await fillInput(d, 0, e.school, true); await fillInput(d, 1, e.degree, true); if (e.field) await fillInput(d, 2, e.field, true);
  if (e.year) await d.run('setFormDate', 1, 0, e.year); const v = await d.run('formValues'); if (!v || !has(v.inputs, e.school)) throw new Error('الخانات ما تعبّت صح، ما حفظت شي'); return saveForm(d);
}
async function addLanguage(d, slug, e) { await d.load(`${BASE}/in/${slug}/details/languages/edit/forms/new/`, 4500); await fillInput(d, 0, e.name, true); if (e.level) await d.run('setFormOption', e.level === 'NATIVE' ? 'NATIVE' : '_' + e.level + '$'); return saveForm(d); }
async function addCert(d, slug, e) { await d.load(`${BASE}/in/${slug}/details/certifications/edit/forms/new/`, 4500); await fillInput(d, 0, e.name); await fillInput(d, 1, e.issuer, true); return saveForm(d); }

async function apply(d, plan, log) {
  const res = [];
  const { slug } = await slugOf(d);
  const step = async (name, fn) => { try { await fn(); res.push({ name, ok: true }); log && log('✓ ' + name); } catch (e) { res.push({ name, ok: false, error: e.message }); log && log('✗ ' + name + ': ' + e.message); } await pause(4000, 9000); };
  if (plan.headline) await step('العنوان', () => setHeadline(d, slug, plan.headline));
  if (plan.about) await step('النبذة', () => setAbout(d, slug, plan.about));
  for (const sk of (plan.skills || []).slice(0, 12)) await step('مهارة: ' + sk, () => addSkill(d, slug, sk));
  for (const e of (plan.experience || []).slice(0, 8)) await step(`خبرة: ${e.role} في ${e.company}`, () => addExperience(d, slug, e));
  for (const e of (plan.describe || []).slice(0, 8)) await step(`وصف: ${e.role} في ${e.company}`, () => describe(d, slug, e));
  for (const e of (plan.education || []).slice(0, 4)) await step(`تعليم: ${e.school}`, () => addEducation(d, slug, e));
  for (const e of (plan.languages || []).slice(0, 5)) await step(`لغة: ${e.name}`, () => addLanguage(d, slug, e));
  for (const e of (plan.certifications || []).slice(0, 6)) await step(`شهادة: ${e.name}`, () => addCert(d, slug, e));
  if (plan.photo) await step('الصورة الشخصية', () => setImage(d, slug, plan.photo, 'photo'));
  if (plan.banner) await step('صورة الغلاف', () => setImage(d, slug, plan.banner, 'banner'));
  return res;
}

module.exports = { read, audit, apply, plan, missing, monthYear, PAGE };
