'use strict';
// ATS-friendly CV: one column, real selectable text, standard headings, no
// images, no tables, no external resources. Rendered to PDF by Chromium.

const fs = require('fs');

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const str = (v, max = 400) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
const arr = (v, max = 40) => (Array.isArray(v) ? v : []).slice(0, max);

const LABELS = {
  en: { summary: 'Professional Summary', experience: 'Experience', education: 'Education', skills: 'Skills', certs: 'Certifications', languages: 'Languages', present: 'Present' },
  ar: { summary: 'نبذة مهنية', experience: 'الخبرات العملية', education: 'التعليم', skills: 'المهارات', certs: 'الشهادات والدورات', languages: 'اللغات', present: 'حتى الآن' }
};

const CSS = `
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #111; }
body { font-family: Arial, "Helvetica Neue", Helvetica, "Segoe UI", Tahoma, "Noto Sans", "Noto Naskh Arabic", sans-serif; font-size: 10.5pt; line-height: 1.38; }
h1 { font-size: 20pt; margin: 0 0 2pt; letter-spacing: .2pt; }
.title { font-size: 12pt; color: #333; margin: 0 0 4pt; }
.contact { font-size: 9.5pt; color: #333; margin: 0 0 8pt; }
.contact span, .meta { unicode-bidi: isolate; }
.contact span + span::before { content: " | "; color: #888; }
h2 { font-size: 11.5pt; text-transform: uppercase; letter-spacing: .6pt; border-bottom: 1px solid #444; margin: 10pt 0 4pt; padding-bottom: 1.5pt; }
[dir="rtl"] h2 { text-transform: none; letter-spacing: 0; }
p { margin: 0 0 4pt; }
.item { margin: 0 0 6pt; page-break-inside: avoid; }
.row { display: flex; justify-content: space-between; gap: 8pt; }
.role { font-weight: bold; }
.meta { color: #444; white-space: nowrap; }
.sub { color: #333; font-style: italic; }
[dir="rtl"] .sub { font-style: normal; }
ul { margin: 2pt 0 0; padding-inline-start: 14pt; }
li { margin: 0 0 1.5pt; }
.inline { margin: 0; }
`;

function section(title, body) {
  return body ? `<h2>${esc(title)}</h2>\n${body}\n` : '';
}

function buildHtml(cv = {}) {
  const lang = cv.lang === 'ar' ? 'ar' : 'en';
  const L = LABELS[lang];
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const contact = [cv.phone, cv.email, cv.city, cv.linkedin].map(v => str(v, 200)).filter(Boolean).map(v => `<span>${esc(v)}</span>`).join('');

  const exp = arr(cv.experience).map(e => {
    e = e || {};
    const dates = [str(e.from, 40), str(e.to, 40) || (str(e.from, 40) ? L.present : '')].filter(Boolean).join(' – ');
    const sub = [str(e.company, 150), str(e.place, 100)].filter(Boolean).join(lang === 'ar' ? '، ' : ', ');
    const bullets = arr(e.bullets, 15).map(b => str(b, 500)).filter(Boolean);
    return `<div class="item"><div class="row"><span class="role">${esc(str(e.role, 150))}</span><span class="meta">${esc(dates)}</span></div>` +
      (sub ? `<div class="sub">${esc(sub)}</div>` : '') +
      (bullets.length ? `<ul>${bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul>` : '') + '</div>';
  }).join('\n');

  const edu = arr(cv.education).map(e => {
    e = e || {};
    return `<div class="item"><div class="row"><span class="role">${esc(str(e.degree, 200))}</span><span class="meta">${esc(str(e.year, 40))}</span></div>` +
      (str(e.school) ? `<div class="sub">${esc(str(e.school, 200))}</div>` : '') + '</div>';
  }).join('\n');

  const list = (v, sep) => { const xs = arr(v, 60).map(x => str(x, 150)).filter(Boolean); return xs.length ? `<p class="inline">${esc(xs.join(sep))}</p>` : ''; };
  const sep = lang === 'ar' ? '، ' : ', ';
  const certs = arr(cv.certs, 30).map(x => str(x, 200)).filter(Boolean);

  return `<!DOCTYPE html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${esc(str(cv.name, 120) || 'CV')}</title>
<style>${CSS}</style>
</head>
<body dir="${dir}">
<h1>${esc(str(cv.name, 120))}</h1>
${str(cv.title) ? `<div class="title">${esc(str(cv.title, 200))}</div>` : ''}
${contact ? `<div class="contact">${contact}</div>` : ''}
${section(L.summary, str(cv.summary, 2000) ? `<p>${esc(str(cv.summary, 2000))}</p>` : '')}${section(L.experience, exp)}${section(L.education, edu)}${section(L.skills, list(cv.skills, sep))}${section(L.certs, certs.length ? `<ul>${certs.map(c => `<li>${esc(c)}</li>`).join('')}</ul>` : '')}${section(L.languages, list(cv.languages, sep))}</body>
</html>`;
}

async function renderPdf(cv, outPath) {
  if (typeof outPath !== 'string' || !outPath.toLowerCase().endsWith('.pdf')) throw new Error('مسار ملف PDF غير صالح');
  const { BrowserWindow, session } = require('electron');
  // Own in-memory session: only the generated data: page may load, no network at all
  // (the app UI's default session blocks data: URLs, so it can't be used here).
  const ses = session.fromPartition('musaed-cv-render');
  if (!ses.__musaedHardened) {
    ses.__musaedHardened = true;
    ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^data:text\/html/i.test(d.url) }));
    ses.setPermissionRequestHandler((_w, _p, cb) => cb(false));
    ses.setPermissionCheckHandler(() => false);
    ses.on('will-download', (e) => e.preventDefault());
  }
  const win = new BrowserWindow({
    show: false, width: 794, height: 1123,
    webPreferences: { partition: 'musaed-cv-render', sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false, webSecurity: true,
      spellcheck: false, images: false, webgl: false, plugins: false, navigateOnDragDrop: false }
  });
  try {
    const wc = win.webContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', e => e.preventDefault());
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(buildHtml(cv)));
    const pdf = await wc.printToPDF({
      pageSize: 'A4', printBackground: true, preferCSSPageSize: false,
      margins: { marginType: 'custom', top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 }
    });
    await fs.promises.writeFile(outPath, pdf, { mode: 0o600 });
    return outPath;
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

// ---- plain-text parser (best effort) -------------------------------------

const HEADINGS = {
  summary: /^(summary|professional summary|profile|about me|objective|career objective|نبذة|نبذة مهنية|نبذه|الملخص|ملخص|الهدف الوظيفي|الهدف|نبذة عني)$/i,
  experience: /^(experience|work experience|professional experience|employment history|work history|الخبرات|الخبرة|الخبرات العملية|الخبرة العملية|الخبرات المهنية|الخبرة المهنية|الخبرات السابقة)$/i,
  education: /^(education|academic background|qualifications|التعليم|المؤهلات|المؤهل العلمي|المؤهلات العلمية|التعليم والمؤهلات)$/i,
  skills: /^(skills|key skills|technical skills|core competencies|المهارات|مهارات|المهارات التقنية|المهارات الشخصية)$/i,
  certs: /^(certifications|certificates|courses|training|licenses|الشهادات|الدورات|الدورات التدريبية|الشهادات والدورات|الرخص المهنية)$/i,
  languages: /^(languages|اللغات|لغات)$/i
};

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE = /(?:\+?966|0)?\s?5\d(?:[\s-]?\d){7}|\+?\d[\d\s-]{8,14}\d/;
const LINKEDIN = /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[^\s)]+/i;
const bulletStrip = s => s.replace(/^[\s•▪●◦\-–*·]+/, '').trim();
const splitList = s => s.split(/[,،;|•\n]+/).map(x => bulletStrip(x)).filter(Boolean);

function headingOf(line) {
  const t = line.replace(/[:：\-–_=*#]+$/g, '').replace(/^[#*\s]+/, '').trim();
  if (!t || t.length > 40) return null;
  for (const [k, re] of Object.entries(HEADINGS)) if (re.test(t)) return k;
  return null;
}

const MON = '(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?|يناير|فبراير|مارس|أبريل|ابريل|مايو|يونيو|يوليو|أغسطس|اغسطس|سبتمبر|أكتوبر|اكتوبر|نوفمبر|ديسمبر|\\d{1,2}[/.])';
const DATE_RANGE = new RegExp(`((?:${MON}\\s*)?\\d{4})\\s*(?:-|–|—|to|إلى|الى|حتى)\\s*((?:${MON}\\s*)?\\d{4}|present|current|now|الآن|حتى الآن|حالياً|حاليا)`, 'i');

function fromText(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n').map(l => l.replace(/\s+$/, '')).slice(0, 2000);
  const cv = { lang: /[\u0600-\u06ff]/.test(text || '') && ((String(text).match(/[\u0600-\u06ff]/g) || []).length > (String(text).match(/[A-Za-z]/g) || []).length) ? 'ar' : 'en' };
  const sections = { head: [] };
  let cur = 'head';
  for (const l of lines) {
    const h = headingOf(l.trim());
    if (h) { cur = h; sections[cur] = sections[cur] || []; continue; }
    sections[cur].push(l);
  }
  const head = sections.head.map(l => l.trim()).filter(Boolean);
  const all = String(text || '');
  const em = all.match(EMAIL); if (em) cv.email = em[0];
  const li = all.match(LINKEDIN); if (li) cv.linkedin = li[0];
  const ph = head.join('\n').match(PHONE); if (ph) cv.phone = ph[0].trim();
  const plainHead = head.filter(l => !EMAIL.test(l) && !LINKEDIN.test(l) && !PHONE.test(l));
  if (plainHead[0]) cv.name = plainHead[0].slice(0, 120);
  if (plainHead[1] && plainHead[1].length < 100) cv.title = plainHead[1];

  const body = k => (sections[k] || []).map(l => l.trim()).filter(Boolean);
  if (sections.summary) cv.summary = body('summary').join(' ').slice(0, 2000);
  if (sections.skills) cv.skills = body('skills').flatMap(splitList).slice(0, 60);
  if (sections.languages) cv.languages = body('languages').flatMap(splitList).slice(0, 20);
  if (sections.certs) cv.certs = body('certs').map(bulletStrip).filter(Boolean).slice(0, 30);

  if (sections.education) {
    cv.education = [];
    for (const l of body('education')) {
      const y = l.match(/(19|20)\d{2}/);
      const isBullet = /^[•▪●◦\-–*·]/.test(l);
      const last = cv.education[cv.education.length - 1];
      if (last && !last.school && !isBullet && !y) { last.school = l; continue; }
      const parts = bulletStrip(l).split(/\s+[-–|,،]\s+|\s+at\s+|\s+من\s+/);
      cv.education.push({ degree: (parts[0] || '').replace(DATE_RANGE, '').replace(/(19|20)\d{2}/, '').trim(), school: (parts[1] || '').replace(/(19|20)\d{2}/, '').trim(), year: y ? y[0] : '' });
    }
  }

  if (sections.experience) {
    cv.experience = [];
    let job = null;
    for (const l of body('experience')) {
      const isBullet = /^[•▪●◦\-–*·]/.test(l);
      if (isBullet && job) { job.bullets.push(bulletStrip(l)); continue; }
      const d = l.match(DATE_RANGE);
      if (job && !isBullet && !job.company && !d && job.bullets.length === 0) { job.company = l; continue; }
      if (job && d && !job.from && job.bullets.length === 0 && l.replace(DATE_RANGE, '').trim().length < 3) { job.from = d[1]; job.to = d[2]; continue; }
      job = { role: '', company: '', place: '', from: d ? d[1] : '', to: d ? d[2] : '', bullets: [] };
      const rest = l.replace(DATE_RANGE, '').replace(/[|,،\-–\s]+$/, '').trim();
      const parts = rest.split(/\s+[-–|@]\s+|\s+at\s+|\s+في\s+|\s*[|]\s*/);
      job.role = (parts[0] || '').trim();
      job.company = (parts[1] || '').trim();
      job.place = (parts[2] || '').trim();
      cv.experience.push(job);
    }
  }
  return cv;
}

module.exports = { buildHtml, renderPdf, fromText, esc };
