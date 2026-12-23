'use strict';
// Rule-based answers for application-form questions (LinkedIn Easy Apply and
// company career sites). Works with no AI. Returns null when unsure, and the
// caller then asks AI (if set) or leaves the job for the user.

const { norm } = require('./filters');

const YES = /^(yes|نعم|اجل|أجل)$/i;
const NO = /^(no|لا)$/i;

function pick(options, re) { return options.find(o => re.test(norm(o))) || null; }

// q: question text, options: [] for free text, kind: 'text'|'number'|'select'|'radio'|'checkbox'|'textarea'
function answer(q, options, kind, p) {
  const t = norm(q || '');
  const years = String(Number(p.yearsExp) || 0);
  const has = (re) => re.test(t);
  const fx = p.facts || {};                       // from the interview
  const about = (words) => (words || []).some(w => { const x = norm(w); return x.length >= 3 && (' ' + t.replace(/[^\p{L}\p{N}+#.]+/gu, ' ') + ' ').includes(' ' + x + ' '); });

  // --- contact / identity
  if (has(/(first name|الاسم الاول)/)) return (p.fullName || '').split(' ')[0] || null;
  if (has(/(last name|surname|family name|اسم العائله)/)) return (p.fullName || '').split(' ').slice(-1)[0] || null;
  if (has(/(full name|^name$|الاسم الكامل|^الاسم)/)) return p.fullName || null;
  if (has(/(e-?mail|البريد|الايميل)/) && !options.length) return p.email || null;
  if (has(/(mobile|phone|الجوال|الهاتف|رقم التواصل)/) && !options.length) return (p.phone || '').replace(/^\+?966/, '0') || null;
  if (has(/(linkedin)/) && !options.length) return p.linkedinUrl || null;
  if (has(/(city|location|المدينه|مكان الاقامه|تسكن)/) && !options.length) return (p.cities || [])[0] || null;
  if (has(/(nationality|الجنسيه)/) && !options.length) return p.nationality || null;

  // --- current job
  if (!options.length && has(/(current|present|latest|last|الحالي|الحاليه|اخر).{0,20}(title|position|role|المسمي|الوظيفه)/)) return fx.title || null;
  if (!options.length && has(/(current|present|latest|last|الحالي|الحاليه|اخر).{0,20}(company|employer|الشركه|جهه العمل)/)) return fx.company || null;
  if (has(/(current|present|last|الحالي).{0,20}(salary|pay|راتب)|(salary|راتب).{0,12}(current|الحالي)/)) return (options.length || kind === 'number') ? null : (/[\u0600-\u06ff]/.test(q) ? 'أفضل أسمع عرضكم أولاً' : 'I would prefer to hear your offer first');
  if (!options.length && has(/(reason for (leaving|change)|why .*(leav|change)|سبب (ترك|تغيير|البحث))/)) return fx.why || null;

  // --- numbers
  if (about(fx.cannot) && has(/(how many years|years of|سنوات|كم سنه)/)) return options.length ? pickNumber(options, 0) : '0';
  if (has(/(how many years|years of (work )?experience|سنوات الخبره|كم سنه)/)) {
    if (options.length) return pickNumber(options, Number(years));
    return years;
  }
  if (has(/(notice period|فتره الاشعار|متى تقدر تباشر|start date|join)/)) {
    if (options.length) return pick(options, /(immediate|فورا|فوري|0|less than|اقل من)/) || options[0];
    return Number(p.noticeDays) ? `${p.noticeDays} days` : (kind === 'number' ? '0' : 'Immediately');
  }
  if (has(/(salary|راتب|الراتب|compensation|expected pay)/)) {
    if (p.expectedSalary) return String(p.expectedSalary);
    if (options.length) return null;                 // never pick a salary band blindly
    return kind === 'number' ? null : 'Negotiable';
  }
  if (has(/(gpa|المعدل)/)) return fx.gpa || p.gpa || null;

  // --- choices
  if (options.length) {
    const yes = options.find(o => YES.test(norm(o).trim()));
    const no = options.find(o => NO.test(norm(o).trim()));
    if (about(fx.cannot) && has(/(experience|خبره|do you|have you|هل)/)) return no || null;
    if (fx.employed != null && has(/(currently (employed|working)|are you employed|على راس العمل|تعمل حاليا|موظف حاليا)/)) return fx.employed ? yes : no;
    const lvl = { 'ضعيف': /(basic|beginner|elementary|limited|مبتدي|ضعيف)/, 'متوسط': /(conversational|intermediate|متوسط)/, 'جيد جداً': /(professional|upper|very good|جيد جدا|متقدم)/, 'ممتاز': /(fluent|advanced|full professional|ممتاز|طلاقه)/ }[fx.english];
    if (lvl && has(/(english|الانجليزيه).*(level|proficien|مستوى|مستوي)|(proficien|مستوى|مستوي).*(english|الانجليزيه)/)) { const o = pick(options, lvl); if (o) return o; if (fx.english === 'ضعيف') return null; }
    if (fx.relocate != null && has(/(relocat|الانتقال)/)) return fx.relocate ? yes : no;
    if (has(/(english|الانجليزيه).*(level|proficien|مستوى)|(proficien|مستوى).*(english|الانجليزيه)/)) return pick(options, /(professional|fluent|advanced|متقدم|ممتاز|طلاقه)/) || options[options.length - 1];
    if (has(/(arabic|العربيه).*(level|proficien|مستوى)/)) return pick(options, /(native|اللغه الام|ممتاز|fluent)/) || options[options.length - 1];
    if (has(/(visa sponsor|sponsorship|كفاله|تحتاج تاشيره)/)) return (p.nationality && /سعود|saudi/i.test(p.nationality)) ? no : null;
    if (has(/(authori[sz]ed|legally|right to work|eligible to work|نظاميا|مصرح)/)) return yes;
    if (has(/(currently (living|based|located|reside)|do you live|reside in|تسكن|مقيم في|ساكن في)/)) {
      const c = norm((p.cities || [])[0] || '');
      const enc = { 'الرياض': 'riyadh', 'جده': 'jeddah', 'الدمام': 'dammam' }[c] || c;
      return (t.includes(c) || (enc && t.includes(enc)) || /(saudi|السعوديه|ksa)/.test(t)) ? yes : null;
    }
    if (has(/(relocat|الانتقال|commut|التنقل|willing|مستعد|available|متاح|on-?site|من المقر|travel|السفر)/)) return yes;
    if (has(/(driving licen|رخصه قياده)/)) return p.driving ? yes : null;
    if (has(/(saudi council|هيئه المهندسين|sce)/)) return p.sce ? yes : no;
    if (has(/(bachelor|degree|بكالوريوس|شهاده جامعيه)/)) return p.degree ? yes : null;
    if (has(/(saudi national|سعودي الجنسيه|are you saudi|هل انت سعودي)/)) return (p.nationality && /سعود|saudi/i.test(p.nationality)) ? yes : no;
    if (about(fx.skills) && has(/(experience (with|in|using)|proficient|خبره في|تجيد|do you (know|use))/) && !/\d/.test(t)) return yes || null;
    if (has(/(privacy|terms|consent|agree|الشروط|اوافق|موافق)/)) return yes || options[0];
    if (has(/(gender|الجنس)/)) return p.gender ? pick(options, new RegExp(p.gender === 'f' ? '(female|انثى)' : '(^male|ذكر)')) : null;
    if (has(/(how did you hear|كيف عرفت|source)/)) return pick(options, /(linkedin)/) || options[0];
    return null;
  }
  if (has(/(cover letter|why .*(you|interested)|لماذا|رساله تغطيه|tell us about)/)) return null; // needs a written answer
  if (has(/(website|portfolio)/)) return p.linkedinUrl || null;
  return null;
}

function pickNumber(options, n) {
  // options like "0-1", "1-3 years", "5+"
  for (const o of options) {
    const m = norm(o).match(/(\d+)\s*[-–to]+\s*(\d+)/);
    if (m && n >= +m[1] && n <= +m[2]) return o;
    const plus = norm(o).match(/(\d+)\s*\+/);
    if (plus && n >= +plus[1]) return o;
  }
  return null;
}

module.exports = { answer };
