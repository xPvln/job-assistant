'use strict';
// Rule-based matching. No AI, no network: plain text rules the user controls.

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

function norm(s) {
  return String(s || '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')            // diacritics + tatweel
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, d => String(AR_DIGITS.indexOf(d)))
    .replace(/[,،]/g, ',')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function hasAny(text, words) {
  const t = norm(text);
  return words.map(norm).filter(Boolean).some(w => t.includes(w));
}
// Title match: the exact phrase, or every main word of it (by its stem), so
// "Landscape Engineer" also matches "Landscaping Engineer / Architect".
function titleMatch(text, titles) {
  const t = norm(text);
  const toks = t.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const stem = (x) => x.length > 6 ? x.slice(0, Math.max(5, x.length - 3)) : x;
  return titles.map(norm).filter(Boolean).some(w => {
    if (t.includes(w)) return true;
    const words = w.split(/\s+/).filter(x => x.length >= 3).map(stem);
    if (words.length < 2) return false;
    // every word present, next to each other (at most one word between), any order
    const pos = words.map(x => toks.map((tk, i) => tk.startsWith(x) ? i : -1).filter(i => i >= 0));
    if (pos.some(p => !p.length)) return false;
    return pos[0].some(i => pos.slice(1).every(p => p.some(j => Math.abs(j - i) <= 2)));
  });
}

// Minimum years required, or null when the ad does not say.
function requiredYears(text) {
  const t = norm(text);
  const nums = [];
  const patterns = [
    /(\d{1,2})\s*(?:\+|-|–|to|الي|حتي)?\s*(?:\d{1,2})?\s*(?:\+)?\s*(?:years?|yrs?|سنوات|سنه|سنين|عام|اعوام)/g,
    /(?:خبره|experience)[^.\n]{0,25}?(\d{1,2})/g
  ];
  for (const re of patterns) {
    let m; while ((m = re.exec(t))) { const n = +m[1]; if (n > 0 && n < 40) nums.push(n); }
  }
  if (/(?:حديث|حديثي) التخرج|fresh graduate|no experience|بدون خبره/.test(t) && !nums.length) return 0;
  return nums.length ? Math.min(...nums) : null;
}

// Highest monthly salary mentioned (SAR), or null.
function maxSalary(text) {
  const t = norm(text).replace(/(\d),(\d{3})/g, '$1$2');
  if (!/(راتب|رواتب|salary|ريال|sar|sr\b|مرتب)/.test(t)) return null;
  const nums = [];
  const re = /(\d{4,6})/g; let m;
  while ((m = re.exec(t))) { const n = +m[1]; if (n >= 1500 && n <= 200000) nums.push(n); }
  return nums.length ? Math.max(...nums) : null;
}

const FOREIGN = ['مصر', 'القاهره', 'الاسكندريه', 'دبي', 'ابوظبي', 'الامارات', 'قطر', 'الدوحه', 'الكويت', 'البحرين', 'عمان', 'الاردن',
  'egypt', 'cairo', 'dubai', 'abu dhabi', 'uae', 'qatar', 'doha', 'kuwait', 'bahrain', 'oman', 'jordan', 'india'];

function cityOk(job, cities) {
  if (!cities || !cities.length) return true;
  const where = `${job.city || ''} ${job.title || ''} ${job.text || ''}`;
  if (hasAny(job.city || '', cities)) return true;
  if (!job.city && hasAny(where, cities)) return true;
  if (!job.city && !hasAny(where, FOREIGN)) return 'unknown';
  return false;
}

// A company the user asked to skip (or works for now). Short names must match
// the company field; the ad text is only searched for names of 5+ letters.
function isBlocked(job, name) {
  const w = norm(name).replace(/^(شركه|مؤسسه|موسسه)\s+/, '').trim();
  if (w.length < 3) return false;
  const word = (t) => (' ' + norm(t).replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ').includes(' ' + w.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ');
  return word(job.company) || word(job.title) || (w.length >= 5 && word(job.text));
}

// Returns { ok: true } or { ok: false, reason }.
function evaluate(job, profile) {
  const titleText = `${job.title} ${job.text || ''}`;
  if (profile.titles.length && !titleMatch(job.title, profile.titles) && (job.titleOnly || !titleMatch((job.text || '').slice(0, 400), profile.titles)))
    return { ok: false, reason: 'المسمى ما يطابق تخصصك' };
  if (profile.exclude.length && hasAny(job.title, profile.exclude))
    return { ok: false, reason: 'المسمى فيه كلمة مستبعدة' };
  if ((profile.blocked || []).some(b => isBlocked(job, b)))
    return { ok: false, reason: 'شركة طلبت أتخطاها' };
  const c = cityOk(job, profile.cities);
  if (c === false) return { ok: false, reason: 'المدينة خارج اختيارك' };
  const yrs = requiredYears(titleText);
  if (yrs !== null && profile.maxYears !== '' && yrs > Number(profile.maxYears))
    return { ok: false, reason: `يطلب ${yrs} سنوات خبرة` };
  // A site that gives the salary as its own field wins over guessing from the text
  // (ad numbers and dates on the page look like salaries).
  const sal = job.salaryMax !== undefined ? job.salaryMax : maxSalary(titleText);
  if (sal !== null && Number(profile.minSalary) > 0 && sal < Number(profile.minSalary))
    return { ok: false, reason: `الراتب ${sal} أقل من حدّك` };
  return { ok: true, cityUnknown: c === 'unknown' };
}

// An ad with no city may come from another country, so a CV is only emailed
// automatically when something in the ad points to Saudi Arabia.
const SAUDI = ['السعوديه', 'المملكه', 'saudi', 'ksa', '+966', '00966', 'ريال', 'سعودي'];
function looksSaudi(job, email) {
  if (/\.sa$/i.test(String(email || '').trim())) return true;
  const text = norm(`${job.title || ''} ${job.text || ''}`).replace(/المملكه (المتحده|الاردنيه|المغربيه)/g, '');
  return hasAny(text, SAUDI);
}

// True when the ad names no city and nothing in it points to Saudi Arabia.
function maybeAbroad(job, email, profile) {
  return cityOk(job, profile.cities) !== true && !looksSaudi(job, email);
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
function extractEmails(text) {
  const found = String(text || '').match(EMAIL_RE) || [];
  return [...new Set(found.map(e => e.replace(/[.,;)]+$/, '').toLowerCase()))]
    .filter(e => !/(example|sentry|wixpress|noreply|no-reply|\.png|\.jpg)/.test(e));
}

module.exports = { norm, hasAny, titleMatch, requiredYears, maxSalary, evaluate, extractEmails, looksSaudi, maybeAbroad };
