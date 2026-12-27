'use strict';
// The "get to know you" interview: one question at a time, the next question
// depends on the previous answers, and the user's own CV pre-fills them.
// Plain rules: no AI and no network. With an AI key the app may add a few
// extra questions (see ai.interviewQuestions), but never depends on it.

const YN = ['نعم', 'لا'];
const MAX_JOBS = 8;
const clean = (v, max = 1500) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);
const lines = (v) => clean(v).split(/\n+/).map(x => x.replace(/^[\s•▪●◦\-–*·]+/, '').trim()).filter(Boolean);
const list = (v) => clean(v).split(/[\n,،;؛]+/).map(x => x.trim()).filter(Boolean);
const yes = (v) => v === 'نعم';

function yearsFrom(cv) {
  const now = new Date().getFullYear(); let from = null;
  for (const e of (cv && cv.experience) || []) { const m = String(e.from || '').match(/(19|20)\d{2}/); if (m) from = Math.min(from || 9999, +m[0]); }
  return from && from <= now ? String(now - from) : '';
}

// The full list of questions that apply, given the answers so far.
function script(a, p = {}, cv = null, extra = []) {
  const q = []; const add = (id, text, o = {}) => q.push({ id, text, kind: 'text', optional: false, value: '', ...o });
  const titles = p.titles || []; const ex = (cv && cv.experience) || []; const edu = ((cv && cv.education) || [])[0] || {};

  add('hasExp', ex.length ? `قرأت سيرتك ولقيت فيها ${ex.length === 1 ? 'وظيفة وحدة' : ex.length + ' وظايف'}. عندك خبرة عملية؟` : 'عندك خبرة عملية؟', { kind: 'choice', options: YN, value: ex.length ? 'نعم' : '' });
  if (yes(a.hasExp)) {
    add('employed', 'تشتغل الحين؟', { kind: 'choice', options: YN });
    for (let i = 0; i < MAX_JOBS; i++) {
      const e = ex[i] || {}; const k = (s) => `job${i}.${s}`;
      if (i > 0) {
        add(k('more'), e.company || e.role ? `لقيت في سيرتك بعد: ${[e.role, e.company].filter(Boolean).join(' - ')}. نتكلم عنها؟` : 'عندك وظيفة ثانية قبلها؟', { kind: 'choice', options: YN });
        if (!yes(a[k('more')])) break;
      }
      const current = i === 0 && yes(a.employed);
      add(k('company'), i === 0 ? (current ? 'وين تشتغل الحين؟ اكتب اسم الشركة.' : 'وش آخر شركة اشتغلت فيها؟') : 'وش اسم الشركة؟', { value: e.company });
      const at = a[k('company')] || 'الشركة';
      add(k('role'), `وش مسماك الوظيفي في ${at}؟`, { value: e.role, hint: 'اكتبه نفس ما هو في العقد.' });
      add(k('place'), 'في أي مدينة؟', { value: e.place, optional: true });
      add(k('from'), 'متى بديت؟', { value: e.from, hint: 'مثل: نوفمبر 2022' });
      if (!current) add(k('to'), 'ومتى خلصت؟', { value: /present|current|now|الآن|حالي/i.test(e.to || '') ? '' : e.to, hint: 'مثل: نوفمبر 2025' });
      add(k('duties'), `وش كنت تسوي بالضبط في ${at}؟`.replace('كنت تسوي', current ? 'تسوي' : 'كنت تسوي'), { kind: 'long', value: (e.bullets || []).join('\n'), hint: 'كل مهمة في سطر. اكتبها بكلامك وبالتفصيل.' });
      add(k('projects'), 'وش أهم المشاريع اللي اشتغلت عليها هناك؟ ومين الجهة صاحبة المشروع؟', { kind: 'long', optional: true });
      add(k('lead'), 'أشرفت على ناس هناك؟', { kind: 'choice', options: YN });
      if (yes(a[k('lead')])) add(k('team'), 'كم شخص تقريباً، ووش كانوا؟', { hint: 'مثل: مشرفين و20 عامل' });
      add(k('win'), 'فيه إنجاز أو رقم تفتخر فيه من هالوظيفة؟', { kind: 'long', optional: true, hint: 'مثل: سلّمنا المشروع قبل موعده بشهر. لا تكتب شي ما صار.' });
      if (!current) add(k('left'), 'ليش تركتها؟', { optional: true });
    }
    add('years', 'كم مجموع سنوات خبرتك في تخصصك؟', { kind: 'number', value: Number(p.yearsExp) ? String(p.yearsExp) : yearsFrom(cv) });
    if (yes(a.employed)) add('why', 'ليش تدوّر وظيفة ثانية؟', { optional: true, hint: 'مثل: أبي خطوة أفضل وتطور.' });
  } else if (a.hasExp) {
    add('training', 'تدربت في مكان أو سويت مشروع تخرج أو تطوع؟ احكِ لي عنه.', { kind: 'long', optional: true });
  }

  add('degree', 'وش آخر شهادة معك؟', { kind: 'choice', options: ['ثانوي', 'دبلوم', 'بكالوريوس', 'ماجستير', 'دكتوراه'] });
  if (a.degree && a.degree !== 'ثانوي') {
    add('major', 'وش تخصصك؟', { value: edu.degree });
    add('school', 'من أي جامعة أو معهد؟', { value: edu.school });
    add('gradYear', 'أي سنة تخرجت؟', { value: edu.year, optional: true });
    add('gpa', 'كم معدلك؟ ومن كم؟', { optional: true, hint: 'مثل: 4.00 من 5' });
  }
  if (titles.some(t => /مهندس|engineer/i.test(t))) add('sce', 'مسجّل في الهيئة السعودية للمهندسين؟', { kind: 'choice', options: YN });
  add('skills', 'وش البرامج والمهارات اللي تعرف لها فعلاً؟', { kind: 'long', value: ((cv && cv.skills) || []).join('، '), hint: 'افصل بينها بفاصلة.' });
  add('cannot', 'وش الأشياء اللي تنطلب في مجالك وما عندك خبرة فيها؟', { kind: 'long', optional: true, hint: 'عشان إذا سألوك في نموذج أجاوب بصدق «لا». افصل بينها بفاصلة.' });
  add('certs', 'عندك دورات أو شهادات مهنية؟', { kind: 'long', optional: true, value: ((cv && cv.certs) || []).join('\n'), hint: 'كل وحدة في سطر.' });
  add('english', 'كيف إنجليزيتك؟', { kind: 'choice', options: ['ضعيف', 'متوسط', 'جيد جداً', 'ممتاز'] });
  add('nationality', 'وش جنسيتك؟', { value: p.nationality });
  add('driving', 'عندك رخصة قيادة؟', { kind: 'choice', options: YN });
  add('notice', 'إذا قبلوك، متى تقدر تباشر؟', { kind: 'choice', options: ['فوراً', 'بعد أسبوعين', 'بعد شهر', 'بعد شهرين'] });
  add('relocate', 'تقبل تنتقل لمدينة ثانية داخل السعودية؟', { kind: 'choice', options: YN });
  add('salaryRule', 'إذا سألوك عن الراتب المتوقع، وش أكتب؟', { kind: 'choice', options: ['لا تكتب رقم', 'اكتب رقم'] });
  if (a.salaryRule === 'اكتب رقم') add('salary', 'كم الراتب المتوقع بالريال؟', { kind: 'number', value: p.expectedSalary });
  add('block', yes(a.employed) ? `فيه شركات ما تبيني أقدّم عليها؟ ${a['job0.company'] || 'شركتك الحالية'} بأتخطاها لحالي.` : 'فيه شركات ما تبيني أقدّم عليها أبداً؟', { optional: true, hint: 'افصل بينها بفاصلة.' });
  add('else', 'فيه شي ثاني تبي الشركات تعرفه عنك؟', { kind: 'long', optional: true });
  (extra || []).slice(0, 8).forEach((t, i) => add('x' + i, clean(t, 300), { kind: 'long', optional: true }));
  for (const x of q) x.value = clean(x.value);
  return q;
}

const answered = (a, id) => Object.prototype.hasOwnProperty.call(a, id);

// What the screen shows: past answers, the next question (null = finished), progress.
function view(iv, p, cv) {
  const a = iv.a || {}; const q = script(a, p, cv, iv.extra);
  const past = q.filter(x => answered(a, x.id)).map(x => ({ id: x.id, text: x.text, answer: a[x.id] }));
  let next = q.find(x => !answered(a, x.id)) || null;
  if (next && iv.edit && iv.edit.id === next.id) next = { ...next, value: iv.edit.value };
  return { past, next, done: !next };
}

// Checks one answer; returns the value to store or throws a message for the user.
function check(iv, p, cv, id, value) {
  const x = script(iv.a || {}, p, cv, iv.extra).find(y => y.id === id);
  if (!x) throw new Error('السؤال غير موجود');
  const v = clean(value);
  if (!v) { if (x.optional) return ''; throw new Error('جاوب على السؤال عشان نكمّل'); }
  if (x.kind === 'choice' && !x.options.includes(v)) throw new Error('اختر واحد من الخيارات');
  if (x.kind === 'number') {
    const n = v.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[,،\s]/g, '');
    if (!/^\d{1,6}$/.test(n)) throw new Error('اكتب رقم');
    if (id === 'years' && +n > 50) throw new Error('الرقم كبير، تأكد منه');
    return n;
  }
  return v;
}

function jobsOf(a) {
  const out = [];
  if (!yes(a.hasExp)) return out;
  for (let i = 0; i < MAX_JOBS; i++) {
    if (i > 0 && !yes(a[`job${i}.more`])) break;
    const g = (s) => a[`job${i}.${s}`] || '';
    if (!g('company')) break;
    out.push({ current: i === 0 && yes(a.employed), company: g('company'), role: g('role'), place: g('place'), from: g('from'), to: g('to'), duties: lines(g('duties')), projects: lines(g('projects')), team: yes(g('lead')) ? g('team') : '', win: lines(g('win')), left: g('left') });
  }
  return out;
}

// Fields of the profile that the answers decide.
function toProfile(a) {
  const o = {}; const jobs = jobsOf(a);
  if (a.hasExp === 'لا') o.yearsExp = 0; else if (a.years) o.yearsExp = Number(a.years);
  if (a.nationality) o.nationality = a.nationality.slice(0, 60);
  if (a.degree) o.degree = ['بكالوريوس', 'ماجستير', 'دكتوراه'].includes(a.degree);
  if (a.sce) o.sce = yes(a.sce);
  if (a.driving) o.driving = yes(a.driving);
  if (a.notice) o.noticeDays = { 'فوراً': 0, 'بعد أسبوعين': 14, 'بعد شهر': 30, 'بعد شهرين': 60 }[a.notice];
  if (a.salaryRule) o.expectedSalary = a.salaryRule === 'اكتب رقم' ? (a.salary || '') : '';
  o.blocked = [...new Set([...list(a.block), ...(jobs[0] && jobs[0].current ? [jobs[0].company] : [])])].slice(0, 30);
  o.facts = {
    employed: a.hasExp === 'لا' ? false : a.employed ? yes(a.employed) : null,
    title: jobs[0] ? jobs[0].role : '', company: jobs[0] ? jobs[0].company : '',
    english: a.english || '', relocate: a.relocate ? yes(a.relocate) : null, gpa: a.gpa || '',
    major: a.major || '', school: a.school || '', why: a.why || '',
    skills: list(a.skills).slice(0, 60), cannot: list(a.cannot).slice(0, 60)
  };
  return o;
}

// Everything the user said, as text for the AI (cover letters, form answers).
function toText(a, extra = []) {
  const L = [];
  for (const j of jobsOf(a)) {
    L.push(`${j.current ? 'Current job' : 'Past job'}: ${j.role} at ${j.company}${j.place ? ', ' + j.place : ''} (${j.from} - ${j.current ? 'present' : j.to})`);
    if (j.duties.length) L.push('  Duties: ' + j.duties.join('; '));
    if (j.projects.length) L.push('  Projects: ' + j.projects.join('; '));
    if (j.team) L.push('  Supervised: ' + j.team);
    if (j.win.length) L.push('  Achievements: ' + j.win.join('; '));
  }
  const add = (l, v) => { if (v) L.push(`${l}: ${v}`); };
  add('Training', a.training); add('Education', [a.degree, a.major, a.school, a.gradYear].filter(Boolean).join(', ')); add('GPA', a.gpa);
  add('Skills', a.skills); add('Has NO experience in', a.cannot); add('Certificates', a.certs); add('English level', a.english);
  add('Can start', a.notice); add('Looking for a new job because', a.why); add('Other', a.else);
  (extra || []).forEach((q, i) => add(clean(q, 200), a['x' + i]));
  return L.join('\n').slice(0, 6000);
}

// Data for the built-in CV maker, always aimed at an English CV. When the user has
// a CV, it stays the base: every job, date, course and contact in it is kept.
function toCv(a, p, old) {
  const E = require('./cvenglish'); const n = (v) => String(v || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const mine = { name: p.nameEn || p.fullName || '', title: (jobsOf(a)[0] || {}).role || (p.titles || [])[0] || '', phone: p.phone || '', email: p.email || '', city: (p.cities || [])[0] || '', linkedin: p.linkedinUrl || '', summary: p.about || '',
    experience: jobsOf(a).map(j => ({ role: j.role, company: j.company, place: j.place, from: j.from, to: j.current ? 'Present' : j.to, bullets: [...j.duties, ...j.projects, ...j.win].slice(0, 8) })),
    education: a.degree ? [{ degree: a.major && /bachelor|master|diploma|بكالوريوس|ماجستير|دبلوم/i.test(a.major) ? a.major : a.degree + (a.major ? ' ' + a.major : ''), school: a.school || '', year: a.gradYear || '' }] : [],
    skills: list(a.skills), certs: lines(a.certs), languages: a.english ? [...(/سعود|saudi|مصر|يمن|سور|[أا]ردن|سودان|كويت|بحرين|[إا]مارات|عمان|قطر|لبنان|فلسطين|عراق|تونس|مغرب|جزائر|ليبي/i.test(p.nationality || a.nationality || '') ? ['Arabic: Native'] : []), 'English: ' + ({ 'ضعيف': 'Basic', 'متوسط': 'Intermediate', 'جيد جداً': 'Very Good', 'ممتاز': 'Fluent' }[a.english] || '')] : [] };
  const o = old || {}; const cv = { lang: 'en' };
  for (const k of ['name', 'title', 'phone', 'email', 'city', 'linkedin', 'summary']) cv[k] = o[k] || mine[k];
  for (const k of ['experience', 'education', 'skills', 'certs', 'languages']) cv[k] = (o[k] && o[k].length ? o[k] : mine[k]) || [];
  if (o.experience && o.experience.length) { const have = o.experience.map(e => n(e.company)); cv.experience = [...mine.experience.filter(e => e.company && !E.hasArabic(e) && !have.some(h => h && (h.includes(n(e.company)) || n(e.company).includes(h)))), ...o.experience]; }
  if (o.skills && o.skills.length) { const have = new Set(o.skills.map(n)); cv.skills = [...o.skills, ...E.quick(mine.skills).filter(x => !E.hasArabic(x) && !have.has(n(x)))].slice(0, 30); }
  return E.quick(cv);
}

module.exports = { script, view, check, toProfile, toText, toCv, jobsOf };
