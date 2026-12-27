'use strict';
// Jadarat (jadarat.sa): the user signs in himself with Nafath in his own Chrome.
// (The Nafath site refuses sign-in from windows inside the app.) We never touch
// credentials. While the session is valid, the extension reads the job list for
// the user's Arabic titles and presses "تقديم" on matches.

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const { evaluate } = require('../filters');

const EXPLORE = 'https://jadarat.sa/Jadarat/ExploreJobs';

// ---- page steps (self-contained: they run inside the page) ----

// 'in' | 'out' | 'rejected' | 'empty'. Waits for the job cards, which load late.
async function jdState() {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  if (!/(^|\.)jadarat\.sa$/.test(location.hostname)) return 'out';
  for (let i = 0; i < 30; i++) {
    const t = document.body ? document.body.innerText : '';
    if (/requested URL was rejected/i.test(t)) return 'rejected';
    if (t.includes('سجل الدخول للتقديم')) return 'out';
    if (document.querySelector('.choices') && [...document.querySelectorAll('button, a')].some(b => b.innerText.trim() === 'التفاصيل')) return 'in';
    await sleep(500);
  }
  return 'empty';
}
// Select one job title in the "المسمى الوظيفي" filter and apply.
// Narrow windows hide the filters behind a button and use a second copy of them,
// so always work with the copy that is on screen.
async function jdTitleFilter(title) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const vis = e => e.getClientRects().length > 0;
  const applyBtn = () => [...document.querySelectorAll('button')].find(b => b.innerText.trim().startsWith('تطبيق الاختيارات') && vis(b));
  if (!applyBtn()) {
    const open = [...document.querySelectorAll('a.filter-button, button.filter-button')].find(vis);
    if (open) open.click();
    for (let i = 0; i < 12 && !applyBtn(); i++) await sleep(500);
  }
  const ch = [...document.querySelectorAll('.choices')].find(vis);
  if (!ch) return 'nofilter';
  // drop preset chips (specialty etc.), they hide many ads
  document.querySelectorAll('.choices').forEach(c => { if (vis(c)) c.querySelectorAll('button[aria-label*="Remove item"]').forEach(b => b.click()); });
  await sleep(500);
  const n = x => x.replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[\u064B-\u0652]/g, '').replace(/\s+/g, ' ').trim();
  const opt = [...ch.querySelectorAll('.choices__item--choice')].find(o => n(o.textContent) === n(title));
  if (!opt) return 'notitle';
  opt.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); opt.click();
  await sleep(500);
  const ap = applyBtn();
  if (!ap) return 'noapply';
  ap.click();
  // the list empties while loading; wait for the cards to come back
  const cards = () => [...document.querySelectorAll('button, a')].some(x => x.innerText.trim() === 'التفاصيل');
  await sleep(1500);
  for (let i = 0; i < 24 && !cards(); i++) await sleep(500);
  await sleep(500);
  return 'ok';
}
function jdCards() {
  const btns = [...document.querySelectorAll('button, a')].filter(b => b.innerText.trim() === 'التفاصيل');
  return btns.map((b, i) => {
    let c = b; for (let k = 0; k < 10 && c; k++) { c = c.parentElement; if (c && c.innerText.includes('تاريخ النشر')) break; }
    const t = (c?.innerText || '').replace(/\s+/g, ' ');
    const lines = (c?.innerText || '').split('\n').map(s => s.trim()).filter(Boolean);
    return {
      i, title: lines[0] || '', company: lines[1] || '',
      date: (t.match(/تاريخ النشر:\s*([\d/]+)/) || [])[1] || '',
      city: (t.match(/[\d/]{10}\s+(\D{2,40}?)\s+القطاع/) || [])[1] || '',
      canApply: /التفاصيل تقديم/.test(t) && !t.includes('تم التقديم'),
      key: t.slice(0, 140)
    };
  });
}
async function jdPage(dir) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const b = [...document.querySelectorAll('button,a')].find(x => new RegExp(dir + ' page', 'i').test(x.getAttribute('aria-label') || ''));
  if (!b || b.disabled) return false;
  b.click();
  // the list empties while loading; wait for the cards to come back
  const cards = () => [...document.querySelectorAll('button, a')].some(x => x.innerText.trim() === 'التفاصيل');
  await sleep(1500);
  for (let i = 0; i < 24 && !cards(); i++) await sleep(500);
  await sleep(500);
  return true;
}
function jdOpenDetails(key) {
  const btns = [...document.querySelectorAll('button, a')].filter(b => b.innerText.trim() === 'التفاصيل');
  for (const b of btns) {
    let c = b; for (let k = 0; k < 10 && c; k++) { c = c.parentElement; if (c && c.innerText.includes('تاريخ النشر')) break; }
    if ((c?.innerText || '').replace(/\s+/g, ' ').slice(0, 140) === key) { b.click(); return true; }
  }
  return false;
}
function jdDetails() {
  const t = document.body.innerText.replace(/\s+/g, ' ');
  const sal = (t.match(/دوام (?:كامل|جزئي)\s+([\d,]+(?:\s*(?:الى|إلى|-)\s*[\d,]+)?)/) || [])[1] || '';
  const yrs = (t.match(/الخبرة العملية\s*(\d+)/) || [])[1];
  return { text: t.slice(0, 4000), salaryText: sal, years: yrs ? +yrs : null };
}
async function jdApply() {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const b = [...document.querySelectorAll('button,a')].find(x => x.innerText.trim() === 'تقديم' && x.offsetParent);
  if (!b) return 'nobutton';
  b.click(); await sleep(2500);
  const d = [...document.querySelectorAll('[role=dialog], .modal, .popup')].find(x => x.innerText.includes('هل أنت متأكد'));
  const c = d && [...d.querySelectorAll('button,a')].find(x => x.innerText.trim() === 'تقديم');
  if (!c) return 'noconfirm';
  c.click(); await sleep(4000);
  return document.body.innerText.includes('تم التقديم بنجاح') ? 'ok' : 'unknown';
}

// ---- flow ----
const gotoPage = (d, dir) => d.run('jdPage', dir).catch(() => false);
async function rewind(d) { for (let i = 0; i < 12 && await gotoPage(d, 'previous'); i++) { /* back to the first page */ } }
// The site forgets the filter on every load, so it is chosen again each time.
async function openList(d, title) {
  await d.load(EXPLORE, 4000);
  if (await d.run('jdState') !== 'in') return 'notready';
  const f = await d.run('jdTitleFilter', title);
  if (f === 'ok') await rewind(d);
  return f;
}
async function openDetails(d, key) {
  for (let p = 0; p < 10; p++) {
    if (await d.run('jdOpenDetails', key).catch(() => false)) { await sleep(4000); return true; }
    if (!(await gotoPage(d, 'next'))) break;
  }
  return false;
}

// Main entry; d is the Chrome driver. Returns { signedIn, results: [{job, status, reason}] }.
// signedIn is null when the site didn't answer properly (nothing to ask the user for).
async function run(d, profile, { limit, isKnown, log, stopped = () => false, onResult = () => {} }) {
  const results = []; let seenCount = 0;
  const add = (r) => { results.push(r); onResult(r); };
  await d.load(EXPLORE, 4000);
  const state = await d.run('jdState');
  if (state === 'out') return { signedIn: false, results };
  if (state !== 'in') { log('جدارات: الموقع ما فتح زين، بجرّب الجولة الجاية'); return { signedIn: null, results }; }
  const titles = profile.titles.filter(t => /[\u0600-\u06FF]/.test(t)).slice(0, 10);
  for (const title of titles) {
    if (stopped() || results.filter(r => r.status === 'applied').length >= limit) break;
    const f = await openList(d, title);
    if (f !== 'ok') { log(f === 'notitle' ? `جدارات: المسمى «${title}» غير موجود في قائمة جدارات` : `جدارات: ما قدرت أفلتر على «${title}» (${f})`); continue; }
    const seen = [];
    for (let p = 0; p < 10; p++) {
      seen.push(...((await d.run('jdCards').catch(() => [])) || []));
      if (!(await gotoPage(d, 'next'))) break;
    }
    seenCount += seen.length;
    for (const c of seen) {
      if (stopped() || results.filter(r => r.status === 'applied').length >= limit) break;
      const id = 'jd:' + (c.company + '|' + c.title + '|' + c.date);
      if (isKnown(id)) continue;
      const job = { id, source: 'جدارات', title: c.title, company: c.company, city: c.city, url: EXPLORE, text: '', posted: c.date };
      if (!c.canApply) { add({ job, status: 'skipped', reason: 'سبق التقديم عليها أو مقفلة' }); continue; }
      const pre = evaluate(job, { ...profile, titles: [] });
      if (!pre.ok) { add({ job, status: 'skipped', reason: pre.reason }); continue; }
      if (await openList(d, title) !== 'ok' || !(await openDetails(d, c.key))) { add({ job, status: 'error', reason: 'ما قدرت أفتح التفاصيل' }); continue; }
      const info = await d.run('jdDetails').catch(() => null);
      if (!info || !info.text) { add({ job, status: 'error', reason: 'ما قدرت أقرأ التفاصيل' }); continue; }
      job.text = `${info.text} الراتب ${info.salaryText} ريال` + (info.years != null ? ` خبرة ${info.years} سنوات` : '');
      const nums = (info.salaryText.replace(/,/g, '').match(/\d+/g) || []).map(Number).filter(n => n >= 1500);
      job.salaryMax = nums.length ? Math.max(...nums) : null;
      const ev = evaluate(job, { ...profile, titles: [] });
      if (!ev.ok) { add({ job, status: 'skipped', reason: ev.reason }); continue; }
      const r = await d.run('jdApply').catch(e => 'error:' + e.message);
      if (r === 'ok') add({ job, status: 'applied', reason: 'تم التقديم بنجاح في جدارات' });
      else add({ job, status: 'error', reason: 'جدارات: ' + r });
      await sleep(2000);
    }
  }
  return { signedIn: true, results, seen: seenCount };
}

module.exports = { run, EXPLORE };
module.exports.PAGE = { jdState, jdTitleFilter, jdCards, jdPage, jdOpenDetails, jdDetails, jdApply };
