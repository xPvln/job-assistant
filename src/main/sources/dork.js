'use strict';
// Jobs that companies post on their own career sites and never on LinkedIn. Finds them with precise
// Google searches ("Google dorking": exact titles + the sites that host career pages), then opens each
// ad to make sure it is real, recent and still open. Public pages only; if Google asks for a check, it stops.
const B = require('../browser');
const { extractEmails, norm, cityIn } = require('../filters');
const { readGoogle, hash } = require('./social');

// No account needed to apply on these: the app can fill the form.
const OPEN_ATS = ['apply.workable.com', 'boards.greenhouse.io', 'job-boards.greenhouse.io', 'jobs.lever.co', 'smartrecruiters.com', 'teamtailor.com', 'recruitee.com', 'zohorecruit.com', 'breezy.hr', 'bamboohr.com'];
// These need the user's own account: found for him, applied by him.
const ACCOUNT_ATS = ['myworkdayjobs.com', 'oraclecloud.com', 'successfactors.com', 'successfactors.eu', 'taleo.net', 'icims.com'];
const NOT = ['linkedin.com', 'bayt.com', 'sabbar.com', 'jooble.org', 'indeed.com', 'naukrigulf.com', 'gulftalent.com', 'glassdoor.com', 'tanqeeb.com', 'haraj.com.sa', 'mourjan.com', 'jobs-arab.com', 'jadarat.sa', 'wikipedia.org', 'facebook.com', 'x.com', 'youtube.com', 'instagram.com', 'tiktok.com'];
const on = (host, list) => list.some(d => host === d || host.endsWith('.' + d));
const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } };

// The same job under the names other companies use: "Landscape Engineer" → "Landscape Specialist", …
const EN = ['Engineer', 'Specialist', 'Inspector', 'Coordinator'], AR = ['مهندس', 'أخصائي', 'مفتش'];
function variants(titles, exclude = []) {
  const out = []; const no = exclude.map(norm).filter(Boolean);
  const add = (t) => { t = t.replace(/\s+/g, ' ').trim(); if (t && !out.some(x => norm(x) === norm(t)) && !no.some(w => norm(t).includes(w))) out.push(t); };
  titles.forEach(add);
  for (const t of titles) {
    const e = EN.find(w => new RegExp(`\\b${w}$`, 'i').test(t.trim())); if (e) for (const w of EN) add(t.trim().replace(new RegExp(`${e}$`, 'i'), w));
    const a = AR.find(w => norm(t).startsWith(norm(w) + ' ')); if (a) for (const w of AR) add(w + ' ' + t.trim().split(/\s+/).slice(1).join(' '));
  }
  return out;
}
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

function queries(profile) {
  const city = (profile.cities || [])[0] || 'الرياض'; const en = cityIn(city) || 'Riyadh'; const all = variants(profile.titles || [], profile.exclude); const q = [];
  const any = (a) => '(' + a.map(x => `"${x}"`).join(' OR ') + ')'; const sites = (a) => '(' + a.map(x => 'site:' + x).join(' OR ') + ')';
  for (const g of chunk(all.filter(t => /[a-z]/i.test(t)), 5).slice(0, 2)) {
    q.push(`${any(g)} "${en}" ${sites(OPEN_ATS)}`, `${any(g)} "${en}" ${sites(ACCOUNT_ATS)}`, `${any(g)} "${en}" (careers OR jobs OR vacancy) site:sa`);
  }
  for (const g of chunk(all.filter(t => /[\u0600-\u06ff]/.test(t)), 5).slice(0, 2)) q.push(`${any(g)} ${city} (وظائف OR توظيف OR "التقديم") site:sa`);
  return q.slice(0, 8);
}

// Runs in the ad's page. Most career sites describe the job for Google in a standard block (JobPosting).
function readAd() {
  const clean = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/[\u200e\u200f\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  let job = null; const look = (o) => { if (!o || job) return; if (Array.isArray(o)) return o.forEach(look); if (typeof o === 'object') { if ([].concat(o['@type'] || []).includes('JobPosting')) job = o; else if (o['@graph']) look(o['@graph']); } };
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) try { look(JSON.parse(s.textContent)); } catch { }
  const body = clean(document.body ? document.body.innerText : '');
  const loc = job ? [].concat(job.jobLocation || []).map(l => { const a = (l && l.address) || {}; return typeof a === 'string' ? a : [a.addressLocality, a.addressRegion, a.addressCountry && a.addressCountry.name || a.addressCountry].filter(x => typeof x === 'string').join(', '); }).filter(Boolean).join(' / ') : '';
  return {
    job: !!job, title: clean(job ? job.title : (document.querySelector('h1') || {}).innerText || document.title).slice(0, 140), company: clean(job && job.hiringOrganization && (job.hiringOrganization.name || job.hiringOrganization)).slice(0, 100),
    city: clean(loc).slice(0, 120), posted: clean(job && job.datePosted).slice(0, 30), until: clean(job && job.validThrough).slice(0, 30), text: (clean(job && job.description) + ' ' + body).slice(0, 6000),
    closed: /(no longer (accepting|available|open)|position (has been )?(filled|closed)|job (has )?(expired|closed)|this job (is|has been) (closed|filled|removed)|page not found|\b404\b|انتهى التقديم|انتهت فترة التقديم|الوظيفة مغلقة|لم يعد متاح|الإعلان منتهي)/i.test(body.slice(0, 5000)),
    form: /(apply|submit|تقديم|قدّم|التقدم)/i.test([...document.querySelectorAll('button, a, input[type=submit]')].map(b => b.innerText || b.value || '').join(' ').slice(0, 20000))
  };
}

// Why an ad can't be trusted, or '' when it is fine. Old pages stay in Google for years.
function stale(ad, now = Date.now()) {
  const until = Date.parse(ad.until), posted = Date.parse(ad.posted);
  if (ad.closed || (until && until < now - 864e5)) return 'مقفلة أو منتهية'; if (posted && now - posted > 60 * 864e5) return 'إعلان قديم';
  if (!ad.job && !ad.form) return 'مو صفحة وظيفة'; return '';
}

async function dork(profile, log, { stopped = () => false, step = () => {}, isKnown = () => false } = {}) {
  const out = []; const links = new Map(); const win = B.makeWindow();
  try {
    for (const q of queries(profile)) {
      if (stopped()) break; step('أدوّر في مواقع الشركات نفسها…');
      await B.load(win, `https://www.google.com/search?q=${encodeURIComponent(q)}&tbs=qdr:m&hl=ar&num=10`, 3500);
      const r = await B.run(win, readGoogle).catch(() => ({ blocked: true, items: [] }));
      if (r.blocked) { log('مواقع الشركات: قوقل طلب تحقق، وقفت البحث هالمرة'); break; }
      for (const it of r.items) { const h = hostOf(it.url); if (h && !on(h, NOT) && !links.has(it.url)) links.set(it.url, it); }
      await B.sleep(8000 + Math.random() * 7000);
    }
    for (const it of [...links.values()].slice(0, 30)) {
      if (stopped()) break; const id = 'co:' + hash(it.url); if (isKnown(id)) continue; const h = hostOf(it.url);
      step(`أقرأ إعلان في ${h}`); await B.load(win, it.url, 3500); const ad = await B.run(win, readAd).catch(() => null); if (!ad) continue;
      const why = stale(ad);
      out.push({ id, source: 'موقع شركة', title: ad.title || it.title.slice(0, 110), company: ad.company || h.replace(/^www\./, ''), city: ad.city, url: it.url, text: ad.text, posted: ad.posted, emails: extractEmails(ad.text).slice(0, 3), applyType: 'link', stale: why, form: on(h, OPEN_ATS), login: on(h, ACCOUNT_ATS), cityKnown: !!ad.city });
      await B.sleep(2500 + Math.random() * 3000);
    }
  } catch (e) { log('مواقع الشركات: ' + e.message); } finally { win.destroy(); }
  return out;
}
module.exports = { dork, queries, variants, stale, readAd };
