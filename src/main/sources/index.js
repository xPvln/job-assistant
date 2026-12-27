'use strict';
// Job sources. Each returns [{ id, source, title, company, city, url, text, posted, emails }].
// Reading only public listing pages, at a gentle pace, from the user's own device.

const { net } = require('electron');
const B = require('../browser');
const { extractEmails } = require('../filters');

// Saudi cities: Arabic name -> mourjan slug.
const CITY_SLUGS = {
  'الرياض': 'al-riyadh', 'جدة': 'jeddah', 'مكة': 'makkah', 'المدينة': 'al-madina', 'الدمام': 'dammam',
  'الخبر': 'al-khobar', 'الطائف': 'taif', 'أبها': 'abha', 'تبوك': 'tabuk', 'بريدة': 'buraydah',
  'حائل': 'hail', 'جازان': 'jazan', 'نجران': 'najran', 'الجبيل': 'jubail', 'الأحساء': 'al-ahsa', 'الخرج': 'al-kharj'
};
const EN_CITY = {
  'الرياض': 'Riyadh', 'جدة': 'Jeddah', 'مكة': 'Makkah', 'المدينة': 'Medina', 'الدمام': 'Dammam', 'الخبر': 'Khobar',
  'الطائف': 'Taif', 'أبها': 'Abha', 'تبوك': 'Tabuk', 'بريدة': 'Buraydah', 'حائل': 'Hail', 'جازان': 'Jazan',
  'نجران': 'Najran', 'الجبيل': 'Jubail', 'الأحساء': 'Al Ahsa', 'الخرج': 'Al Kharj'
};

async function getJSON(url) {
  const r = await net.fetch(url, { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

// 1) Workable public job search (official public JSON used by jobs.workable.com).
async function workable(profile, log) {
  const out = [];
  const queries = profile.titles.filter(t => /[a-z]/i.test(t)).slice(0, 10);
  const cities = profile.cities.length ? profile.cities : ['الرياض'];
  for (const city of cities.slice(0, 3)) {
    const loc = (EN_CITY[city] || city) + ', Saudi Arabia';
    for (const q of queries) {
      try {
        const j = await getJSON(`https://jobs.workable.com/api/v1/jobs?query=${encodeURIComponent(q)}&location=${encodeURIComponent(loc)}&day_range=14`);
        for (const x of j.jobs || []) {
          const text = [x.description, x.requirementsSection, x.benefitsSection].join(' ').replace(/<[^>]+>/g, ' ');
          out.push({
            id: 'wk:' + x.id, source: 'Workable', title: x.title, company: x.company?.title || '',
            city: x.location?.city || '', url: x.url, text: text.slice(0, 6000), posted: x.created || '',
            emails: extractEmails(text), applyType: 'link'
          });
        }
      } catch (e) { log(`Workable: ${q} — ${e.message}`); }
      await B.sleep(1500);
    }
  }
  return out;
}

// 2) jobs-arab.com — newest ads per city (5 pages), filtered locally.
async function jobsArab(profile, log) {
  const out = [];
  const cities = profile.cities.length ? profile.cities : ['الرياض'];
  const win = B.makeWindow();
  try {
    for (const city of cities.slice(0, 3)) {
      for (let p = 1; p <= 5; p++) {
        const base = `https://www.jobs-arab.com/sa/job-location/${encodeURIComponent(city)}/`;
        await B.load(win, p === 1 ? base : `${base}page/${p}/`, 1800);
        const items = await B.run(win, () => {
          const seen = new Set();
          return [...document.querySelectorAll('a[href*="/sa/jobs/"]')]
            .filter(a => /\/sa\/jobs\/\d+/.test(a.href) && !seen.has(a.href) && seen.add(a.href))
            .map(a => {
              const card = a.closest('.job-details')?.parentElement || a.parentElement;
              return { url: a.href.split('?')[0], title: a.innerText.trim(), snippet: (card?.innerText || '').replace(/\s+/g, ' ').slice(0, 500) };
            });
        }).catch(() => []);
        if (!items.length) break;
        for (const it of items) {
          const id = 'ja:' + (it.url.match(/jobs\/(\d+)/) || [])[1];
          out.push({ id, source: 'وظائف العرب', title: it.title, company: '', city: city, url: it.url, text: it.snippet, posted: '', emails: [], applyType: 'reveal' });
        }
        await B.sleep(1200);
      }
    }
  } catch (e) { log('وظائف العرب: ' + e.message); } finally { win.destroy(); }
  return out;
}

// Reads the full ad page (description). Emails on jobs-arab sit behind a
// CAPTCHA, so the user reveals them himself (see engine "reveal" flow).
async function jobsArabDetails(job) {
  const win = B.makeWindow();
  try {
    await B.load(win, job.url, 1500);
    const info = await B.run(win, () => {
      const art = document.querySelector('article') || document.body;
      const parts = [...art.querySelectorAll('h1, .job-meta, .job-description, .job-section-benefits_with_salary')];
      const t = (parts.length ? parts.map(e => e.innerText).join(' ') : art.innerText);
      return t.replace(/\s+/g, ' ').slice(0, 6000);
    });
    return { text: info, emails: extractEmails(info) };
  } catch { return { text: job.text, emails: [] }; } finally { win.destroy(); }
}

// 3) mourjan.com — newest vacancies per city.
async function mourjan(profile, log) {
  const out = [];
  const cities = profile.cities.length ? profile.cities : ['الرياض'];
  const win = B.makeWindow();
  try {
    for (const city of cities.slice(0, 3)) {
      const slug = CITY_SLUGS[city];
      if (!slug) continue;
      const had = new Set();
      for (let p = 1; p <= 4; p++) {
      await B.load(win, `https://www.mourjan.com/sa/${slug}/vacancies/${p > 1 ? p + '/' : ''}`, 2000);
      const items = await B.run(win, () => {
        const seen = new Set();
        return [...document.querySelectorAll('a[href]')]
          .filter(a => /\/vacancies\/\d{6,}\/?$/.test(a.getAttribute('href')))
          .filter(a => !seen.has(a.href) && seen.add(a.href))
          .map(a => {
            const c = a.closest('.content') || a.parentElement;
            const t = (c?.innerText || a.innerText).replace(/\s+/g, ' ').trim();
            return { url: a.href, title: (t.split(/[–\-|•]/).map(x => x.trim()).find(x => x.length > 3) || t).slice(0, 120), text: t.slice(0, 1500) };
          });
      }).catch(() => []);
      const fresh = items.filter(it => !had.has(it.url) && had.add(it.url)); if (!fresh.length) break;
      for (const it of fresh) {
        out.push({ id: 'mj:' + (it.url.match(/(\d{6,})/) || [])[1], source: 'مرجان', title: it.title, company: '', city, url: it.url, text: it.text, posted: '', emails: extractEmails(it.text), applyType: 'link' });
      }
      await B.sleep(1500);
      }
    }
  } catch (e) { log('مرجان: ' + e.message); } finally { win.destroy(); }
  return out;
}

module.exports = { workable, jobsArab, jobsArabDetails, mourjan, CITY_SLUGS };
