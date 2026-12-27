'use strict';
// The email that goes with the CV when the user kept the standard message:
// short, polite, in the language of the ad, built only from what the user said.
const AR = /[\u0600-\u06ff]/;
const adLang = (job) => { const t = `${job.title || ''} ${job.text || ''}`; const a = (t.match(/[\u0600-\u06ff]/g) || []).length, e = (t.match(/[A-Za-z]/g) || []).length; return a >= e * 0.6 ? 'ar' : 'en'; };
const enName = (p) => { const c = (p.cvRead && p.cvRead.name) || ''; const n = [p.nameEn, c, p.fullName].find(x => x && !AR.test(x)) || p.fullName || ''; return n === n.toUpperCase() ? n.toLowerCase().replace(/(^|[\s-])[a-z]/g, c => c.toUpperCase()) : n; };
const phoneOk = (v) => /^(?:\+?966|00966|0)?5\d{8}$/.test(String(v || '').replace(/[\s()-]/g, ''));
const phoneOf = (p) => (phoneOk(p.phone) ? p.phone : (p.cvRead && phoneOk(p.cvRead.phone) && p.cvRead.phone) || p.phone || '');
const DEG = { 'دبلوم': 'a diploma', 'بكالوريوس': "a bachelor's degree", 'ماجستير': "a master's degree", 'دكتوراه': 'a PhD' };

// Posts have no real title, only a first sentence: use the user's own title that the post mentions.
function titleOf(job, p) {
  const t = String(job.title || '').replace(/\s+/g, ' ').trim(); if (t && t.length <= 60 && !job.titleOnly) return t;
  const n = (s) => String(s).toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه'); const all = n(`${t} ${job.text || ''}`); const hit = (p.titles || []).filter(x => all.includes(n(x))).sort((a, b) => b.length - a.length);
  return hit.find(x => AR.test(x) === (adLang(job) === 'ar')) || hit[0] || (t.length <= 60 ? t : '');
}
function build(job, p) {
  const lang = adLang(job); const y = Number(p.yearsExp) || 0; const a = (p.interview && p.interview.a) || {}; const f = p.facts || {}; const cur = ((p.cvRead && p.cvRead.experience) || [])[0] || {};
  const title = titleOf(job, p); const now = Number(p.noticeDays) === 0 && p.interview && p.interview.done;
  if (lang === 'ar') {
    const s = []; const major = AR.test(f.major || '') ? ' ' + f.major : '';
    if (y > 0) s.push(`لديّ خبرة ${y === 1 ? 'سنة' : y === 2 ? 'سنتين' : y <= 10 ? y + ' سنوات' : y + ' سنة'} في المجال`); if (a.degree && a.degree !== 'ثانوي') s.push(`وحاصل على ${a.degree}${a.degree === 'بكالوريوس' || a.degree === 'ماجستير' || a.degree === 'دبلوم' ? major : ''}`);
    return { lang, subject: '', body: `السلام عليكم ورحمة الله وبركاته،\n\nأتقدم لوظيفة ${title ? '«' + title + '»' : 'المعلن عنها'}، ومرفق لكم سيرتي الذاتية.\n${s.length ? s.join('، ').replace(/^و/, '') + '.\n' : ''}${now ? 'متاح للمباشرة فوراً، ' : ''}ويسعدني حضور المقابلة في الوقت المناسب لكم.\n\nشاكر لكم وقتكم،\n${p.fullName || ''}\n${phoneOf(p)}` };
  }
  const role = cur.role && !AR.test(cur.role) ? cur.role : ''; const lines = [];
  if (y > 0 && role) lines.push(`I bring ${y} year${y > 1 ? 's' : ''} of experience, most recently as ${/^[aeiou]/i.test(role) ? 'an' : 'a'} ${role}.`); else if (y > 0) lines.push(`I bring ${y} year${y > 1 ? 's' : ''} of relevant experience.`); else if (role) lines.push(`My most recent role was ${role}.`);
  if (DEG[a.degree]) lines.push(`I hold ${DEG[a.degree]}${f.major && !AR.test(f.major) && !/bachelor|master|diploma/i.test(f.major) ? ' in ' + f.major : ''}.`);
  return { lang, subject: '', body: `Dear Hiring Team,\n\nI would like to apply for the ${title && !AR.test(title) ? title : 'advertised'} position. My CV is attached for your review.\n${lines.length ? '\n' + lines.join(' ') + '\n' : ''}\n${now ? 'I am available to start immediately and' : 'I'} would welcome the chance to discuss the role in an interview.\n\nBest regards,\n${enName(p)}\n${phoneOf(p)}` };
}
// A short hello to a recruiter who just accepted the invitation.
function hello(p, c) {
  const ar = AR.test(c.name || ''); const y = Number(p.yearsExp) || 0; const t = (p.titles || []); const title = t.find(x => AR.test(x) === ar) || t[0] || ''; const first = String(c.name || '').split(' ')[0]; const nm = first && first === first.toUpperCase() ? first[0] + first.slice(1).toLowerCase() : first;
  if (ar) return `السلام عليكم ${nm}، شكراً على قبول الدعوة. أبحث عن فرصة ${title}${(p.cities || [])[0] ? ' في ' + p.cities[0] : ''}${y ? `، ولديّ خبرة ${y === 1 ? 'سنة' : y === 2 ? 'سنتين' : y <= 10 ? y + ' سنوات' : y + ' سنة'}` : ''}. إذا عندكم شاغر مناسب يسعدني أرسل لكم سيرتي الذاتية. ${p.fullName || ''}`;
  const city = require('./cvenglish').word((p.cities || [])[0] || ''); return `Hi ${nm}, thank you for connecting. I am looking for ${AR.test(title) ? 'a new' : /^[aeiou]/i.test(title) ? 'an ' + title : 'a ' + title} opportunity${city && !AR.test(city) ? ' in ' + city : ''}${y ? ` and bring ${y} year${y > 1 ? 's' : ''} of experience` : ''}. If you have a suitable opening, I would be glad to send you my CV. Best regards, ${enName(p)}`;
}
// Some ads tell applicants what to write in the subject line.
function askedSubject(text) { const m = String(text || '').match(/(?:subject(?: line)?|عنوان (?:الرسالة|الايميل|الإيميل|البريد)|موضوع (?:الرسالة|الايميل|الإيميل|البريد)|في خانة الموضوع)[^"“«\n]{0,30}["“«]([^"”»\n]{3,80})["”»]/i); return m ? m[1].trim() : ''; }
module.exports = { hello, titleOf, build, adLang, enName, phoneOk, phoneOf, askedSubject };
