'use strict';
// Hiring posts on X (read only, with the user's own sign-in) and Google results.
// Nothing is ever posted, liked or followed.

const B = require('../browser');
const { extractEmails } = require('../filters');

const XPART = 'persist:x';
function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
const titleFrom = (t) => (t.split(/[.!؟?\n•|]/).find(x => /(مطلوب|hiring|وظيف|نبحث|vacanc|looking for|فرصة)/i.test(x)) || t.slice(0, 90)).trim().slice(0, 110);

async function xLoggedIn(win) {
  await B.load(win, 'https://x.com/home', 4000);
  return !/\/(login|i\/flow)/.test(win.webContents.getURL());
}

function readTweets() {
  const clean = (s) => String(s || '').replace(/[\u200e\u200f\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  return [...document.querySelectorAll('article[data-testid="tweet"]')].map(a => {
    const t = clean(a.querySelector('[data-testid="tweetText"]')?.innerText || '');
    const link = [...a.querySelectorAll('a[href*="/status/"]')].map(x => x.href).find(h => /\/status\/\d+$/.test(h)) || '';
    const time = a.querySelector('time')?.getAttribute('datetime') || '';
    return { t, link, time };
  }).filter(x => x.t.length > 30);
}

async function x(profile, log) {
  const out = [];
  const win = B.makeWindow({ partition: XPART });
  try {
    if (!(await xLoggedIn(win))) { log('X: مو مسجّل دخول، تخطيت'); return { needsLogin: true, jobs: [] }; }
    const city = (profile.cities || [])[0] || 'الرياض';
    for (const t of profile.titles.slice(0, 8)) {
      const q = /[a-z]/i.test(t) ? `"${t}" (hiring OR vacancy) (Riyadh OR KSA OR Saudi) -filter:replies` : `"مطلوب ${t}" ${city} -filter:replies`;
      await B.load(win, `https://x.com/search?q=${encodeURIComponent(q)}&f=live`, 5000);
      await B.run(win, () => window.scrollBy(0, 2000)); await B.sleep(2500);
      const tweets = await B.run(win, readTweets).catch(() => []);
      for (const tw of tweets) {
        if (tw.time && Date.now() - Date.parse(tw.time) > 14 * 864e5) continue;
        const emails = extractEmails(tw.t);
        out.push({ id: 'x:' + ((tw.link.match(/status\/(\d+)/) || [])[1] || hash(tw.t)), titleOnly: true, source: 'X', title: titleFrom(tw.t), company: '', city: '', url: tw.link, text: tw.t, posted: tw.time, emails, applyType: emails.length ? 'email' : 'post' });
      }
      await B.sleep(3000);
    }
  } catch (e) { log('X: ' + e.message); } finally { win.destroy(); }
  return { needsLogin: false, jobs: out };
}

function readGoogle() {
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  if (/\/sorry\//.test(location.pathname) || document.querySelector('form#captcha-form, iframe[src*="recaptcha"]')) return { blocked: true, items: [] };
  const items = [...document.querySelectorAll('#search a h3')].map(h => {
    const a = h.closest('a'); const box = h.closest('div[data-hveid], .g') || a.parentElement;
    return { title: clean(h.innerText), url: a.href, text: clean(box?.innerText || '') };
  }).filter(x => /^https:/.test(x.url) && !/google\./.test(new URL(x.url).host));
  return { blocked: false, items: items.slice(0, 10) };
}

async function google(profile, log) {
  const out = []; let off = false;
  const win = B.makeWindow();
  try {
    const city = (profile.cities || [])[0] || 'الرياض';
    for (const t of profile.titles.slice(0, 8)) for (const start of [0, 10]) {
      if (off) break;
      const q = `"${t}" ${city} (وظيفة OR مطلوب OR hiring) ("@gmail.com" OR "السيرة الذاتية" OR "CV")`;
      await B.load(win, `https://www.google.com/search?q=${encodeURIComponent(q)}&tbs=qdr:m&hl=ar&num=10${start ? '&start=' + start : ''}`, 3500);
      const r = await B.run(win, readGoogle).catch(() => ({ blocked: true, items: [] }));
      if (r.blocked) { log('قوقل طلب تحقق، تخطيته هالمرة'); off = true; break; }
      for (const it of r.items) {
        const emails = extractEmails(it.text);
        out.push({ id: 'g:' + hash(it.url), source: 'قوقل', title: it.title.slice(0, 110), company: '', city: '', url: it.url, text: it.text, posted: '', emails, applyType: emails.length ? 'email' : 'link' });
      }
      await B.sleep(6000);
    }
  } catch (e) { log('قوقل: ' + e.message); } finally { win.destroy(); }
  return out;
}

module.exports = { XPART, x, google, xLoggedIn, readGoogle, hash };
