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

const PAGE = { readEditField, markEditField, readSkills, profileFlags, markPhotoButton, markBannerButton, markAnyBtn, markOption, dialogOpen };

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
  await d.load(`${BASE}/in/${s}/`, 3000);
  return { ...flags, headline: headline || '', about: about || '', skills };
}

// Rule-based audit (works without AI).
function audit(cur, profile) {
  const items = [];
  const t = (profile.titles || []).find(x => /[a-z]/i.test(x)) || profile.titles?.[0] || '';
  const add = (ok, title, tip) => items.push({ ok, title, tip });
  add(cur.hasPhoto, 'صورة شخصية', 'الحسابات اللي فيها صورة تجيها مشاهدات ورسائل أكثر بكثير.');
  add(cur.hasBanner, 'صورة غلاف', 'غلاف بسيط فيه مسماك يخلي البروفايل احترافي.');
  add(!!cur.headline && cur.headline.toLowerCase().includes(t.toLowerCase().split(' ')[0] || '~'), 'العنوان فيه المسمى اللي تبيه', `الريكروترز يدوّرون بالمسمى، فحط «${t}» في أول العنوان.`);
  add((cur.about || '').length >= 500, 'نبذة كافية (500 حرف أو أكثر)', 'نبذة فيها خبرتك وإنجازاتك والمسمى اللي تبيه.');
  add((cur.skills || []).length >= 10, 'عشر مهارات أو أكثر', 'المهارات تدخل في نتائج بحث الريكروترز.');
  add(cur.openToWork, '«Open to Work» مفعّلة', 'فعّلها عشان تطلع للريكروترز.');
  if (cur.openToWork && cur.otwEveryone) items.push({ ok: false, title: '«Open to Work» ظاهرة للكل', tip: 'تقدر تخليها للريكروترز بس من إعدادات Open to Work، إذا ما تبي مديرك الحالي يشوفها.', manual: true });
  return items;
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

async function apply(d, plan, log) {
  const res = [];
  const { slug } = await slugOf(d);
  const step = async (name, fn) => { try { await fn(); res.push({ name, ok: true }); log && log('✓ ' + name); } catch (e) { res.push({ name, ok: false, error: e.message }); log && log('✗ ' + name + ': ' + e.message); } await pause(4000, 9000); };
  if (plan.headline) await step('العنوان', () => setHeadline(d, slug, plan.headline));
  if (plan.about) await step('النبذة', () => setAbout(d, slug, plan.about));
  for (const sk of (plan.skills || []).slice(0, 12)) await step('مهارة: ' + sk, () => addSkill(d, slug, sk));
  if (plan.photo) await step('الصورة الشخصية', () => setImage(d, slug, plan.photo, 'photo'));
  if (plan.banner) await step('صورة الغلاف', () => setImage(d, slug, plan.banner, 'banner'));
  return res;
}

module.exports = { read, audit, apply, PAGE };
