'use strict';
// Jadarat (jadarat.sa): the user signs in himself with Nafath inside the app's
// own browser. We never touch credentials. While the session is valid, we read
// the job list for the user's Arabic titles and press "تقديم" on matches.

const B = require('../browser');
const { evaluate } = require('../filters');

const EXPLORE = 'https://jadarat.sa/Jadarat/ExploreJobs';

async function isSignedIn(win) {
  return B.run(win, () => {
    const t = document.body.innerText;
    return !t.includes('سجل الدخول للتقديم') && !!document.querySelector('.choices');
  }).catch(() => false);
}

// Select one job title in the "المسمى الوظيفي" filter and apply.
async function applyTitleFilter(win, title) {
  return B.run(win, async (title) => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const ch = document.querySelectorAll('.choices')[0];
    if (!ch) return 'nofilter';
    ch.querySelectorAll('button[aria-label*="Remove item"]').forEach(b => b.click());
    // specialty chip hides many ads — remove it if present
    document.querySelectorAll('.choices').forEach(c => {
      if (c !== ch) c.querySelectorAll('button[aria-label*="Remove item"]').forEach(b => b.click());
    });
    await sleep(500);
    const n = x => x.replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[\u064B-\u0652]/g, '').replace(/\s+/g, ' ').trim();
    const opt = [...ch.querySelectorAll('.choices__item--choice')].find(o => n(o.innerText) === n(title));
    if (!opt) return 'notitle';
    opt.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); opt.click();
    await sleep(500);
    const ap = [...document.querySelectorAll('button')].find(b => b.innerText.trim().startsWith('تطبيق الاختيارات') && b.offsetParent);
    if (!ap) return 'noapply';
    ap.click(); await sleep(4000);
    return 'ok';
  }, title);
}

async function readCards(win) {
  return B.run(win, () => {
    const btns = [...document.querySelectorAll('button, a')].filter(b => b.innerText.trim() === 'التفاصيل');
    return btns.map((b, i) => {
      let c = b; for (let k = 0; k < 10 && c; k++) { c = c.parentElement; if (c && c.innerText.includes('تاريخ النشر')) break; }
      const t = (c?.innerText || '').replace(/\s+/g, ' ');
      const lines = (c?.innerText || '').split('\n').map(s => s.trim()).filter(Boolean);
      return {
        i, title: lines[0] || '', company: lines[1] || '',
        date: (t.match(/تاريخ النشر:\s*([\d/]+)/) || [])[1] || '',
        city: (t.match(/[\d/]{10}\s+(\S+)\s+القطاع/) || [])[1] || '',
        canApply: /التفاصيل تقديم/.test(t) && !t.includes('تم التقديم'),
        key: t.slice(0, 140)
      };
    });
  }).catch(() => []);
}

async function gotoPage(win, dir) {
  return B.run(win, async (dir) => {
    const b = [...document.querySelectorAll('button,a')].find(x => new RegExp(dir + ' page', 'i').test(x.getAttribute('aria-label') || ''));
    if (!b || b.disabled) return false;
    b.click(); await new Promise(r => setTimeout(r, 3500)); return true;
  }, dir).catch(() => false);
}

async function openDetails(win, key) {
  for (let p = 0; p < 4; p++) {
    const clicked = await B.run(win, (key) => {
      const btns = [...document.querySelectorAll('button, a')].filter(b => b.innerText.trim() === 'التفاصيل');
      for (const b of btns) {
        let c = b; for (let k = 0; k < 10 && c; k++) { c = c.parentElement; if (c && c.innerText.includes('تاريخ النشر')) break; }
        if ((c?.innerText || '').replace(/\s+/g, ' ').slice(0, 140) === key) { b.click(); return true; }
      }
      return false;
    }, key).catch(() => false);
    if (clicked) { await B.sleep(4000); return true; }
    if (!(await gotoPage(win, 'next'))) break;
  }
  return false;
}

async function readDetails(win) {
  return B.run(win, () => {
    const t = document.body.innerText.replace(/\s+/g, ' ');
    const sal = (t.match(/دوام (?:كامل|جزئي)\s+([\d,]+(?:\s*(?:الى|إلى|-)\s*[\d,]+)?)/) || [])[1] || '';
    const yrs = (t.match(/الخبرة العملية\s*(\d+)/) || [])[1];
    return { text: t.slice(0, 4000), salaryText: sal, years: yrs ? +yrs : null };
  }).catch(() => ({ text: '', salaryText: '', years: null }));
}

async function pressApply(win) {
  return B.run(win, async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const b = [...document.querySelectorAll('button,a')].find(x => x.innerText.trim() === 'تقديم' && x.offsetParent);
    if (!b) return 'nobutton';
    b.click(); await sleep(2500);
    const d = [...document.querySelectorAll('[role=dialog], .modal, .popup')].find(x => x.innerText.includes('هل أنت متأكد'));
    const c = d && [...d.querySelectorAll('button,a')].find(x => x.innerText.trim() === 'تقديم');
    if (!c) return 'noconfirm';
    c.click(); await sleep(4000);
    return document.body.innerText.includes('تم التقديم بنجاح') ? 'ok' : 'unknown';
  }).catch(e => 'error:' + e.message);
}

// Main entry. Returns { signedIn, results: [{job, status, reason}] }.
async function run(profile, { limit, isKnown, log }) {
  const results = [];
  const win = B.makeWindow();
  try {
    await B.load(win, EXPLORE, 5000);
    if (!(await isSignedIn(win))) return { signedIn: false, results };
    const titles = profile.titles.filter(t => /[\u0600-\u06FF]/.test(t)).slice(0, 4);
    for (const title of titles) {
      if (results.filter(r => r.status === 'applied').length >= limit) break;
      await B.load(win, EXPLORE, 4000);
      const f = await applyTitleFilter(win, title);
      if (f !== 'ok') { log(`جدارات: المسمى «${title}» غير موجود في قائمة جدارات`); continue; }
      // go back to first page
      while (await gotoPage(win, 'previous')) { /* rewind */ }
      const seen = [];
      for (let p = 0; p < 3; p++) {
        seen.push(...(await readCards(win)));
        if (!(await gotoPage(win, 'next'))) break;
      }
      for (const c of seen) {
        if (results.filter(r => r.status === 'applied').length >= limit) break;
        const id = 'jd:' + (c.company + '|' + c.title + '|' + c.date);
        if (isKnown(id)) continue;
        const job = { id, source: 'جدارات', title: c.title, company: c.company, city: c.city, url: EXPLORE, text: '', posted: c.date };
        if (!c.canApply) { results.push({ job, status: 'skipped', reason: 'سبق التقديم عليها' }); continue; }
        const pre = evaluate(job, { ...profile, titles: [] });
        if (!pre.ok) { results.push({ job, status: 'skipped', reason: pre.reason }); continue; }
        await B.load(win, EXPLORE, 4000);
        while (await gotoPage(win, 'previous')) { /* rewind */ }
        if (!(await openDetails(win, c.key))) { results.push({ job, status: 'error', reason: 'ما قدرت أفتح التفاصيل' }); continue; }
        const d = await readDetails(win);
        job.text = `${d.text} الراتب ${d.salaryText} ريال` + (d.years != null ? ` خبرة ${d.years} سنوات` : '');
        const ev = evaluate(job, { ...profile, titles: [] });
        if (!ev.ok) { results.push({ job, status: 'skipped', reason: ev.reason }); continue; }
        const r = await pressApply(win);
        if (r === 'ok') results.push({ job, status: 'applied', reason: 'تم التقديم بنجاح في جدارات' });
        else results.push({ job, status: 'error', reason: 'جدارات: ' + r });
        await B.sleep(2000);
      }
    }
    return { signedIn: true, results };
  } finally { win.destroy(); }
}

module.exports = { run, EXPLORE };
