'use strict';
// The CV the app makes is always in English. Common Arabic answers are turned
// into English here; the rest needs the free AI key or the user's own words.
const AR = /[\u0600-\u06ff]/;
const n = (s) => String(s || '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[\u064b-\u0652\u0640]/g, '').replace(/\s+/g, ' ').trim();
const D = {
  'الرياض': 'Riyadh', 'جده': 'Jeddah', 'مكه': 'Makkah', 'المدينه': 'Madinah', 'المدينه المنوره': 'Madinah', 'مكه المكرمه': 'Makkah', 'الدمام': 'Dammam', 'الخبر': 'Khobar', 'الخرج': 'Al Kharj', 'الطايف': 'Taif', 'الطائف': 'Taif', 'ابها': 'Abha', 'تبوك': 'Tabuk', 'بريده': 'Buraydah', 'حايل': 'Hail', 'حائل': 'Hail', 'جازان': 'Jazan', 'الاحساء': 'Al Ahsa', 'الجبيل': 'Jubail', 'نجران': 'Najran', 'السعوديه': 'Saudi Arabia',
  'ثانوي': 'High School Diploma', 'دبلوم': 'Diploma', 'بكالوريوس': "Bachelor's Degree", 'ماجستير': "Master's Degree", 'دكتوراه': 'PhD',
  'حتي الان': 'Present', 'الان': 'Present', 'حاليا': 'Present', 'العربيه': 'Arabic', 'الانجليزيه': 'English', 'عربي': 'Arabic', 'انجليزي': 'English',
  'جامعه الملك سعود': 'King Saud University', 'جامعه الامام محمد بن سعود الاسلاميه': 'Imam Mohammad Ibn Saud Islamic University', 'جامعه الامام': 'Imam Mohammad Ibn Saud Islamic University', 'جامعه الملك عبدالعزيز': 'King Abdulaziz University', 'جامعه الملك فيصل': 'King Faisal University', 'جامعه القصيم': 'Qassim University', 'جامعه الملك خالد': 'King Khalid University', 'جامعه ام القري': 'Umm Al-Qura University', 'جامعه الاميره نوره': 'Princess Nourah bint Abdulrahman University', 'جامعه الملك فهد للبترول والمعادن': 'King Fahd University of Petroleum and Minerals', 'جامعه المجمعه': 'Majmaah University', 'جامعه شقراء': 'Shaqra University', 'جامعه الامير سطام': 'Prince Sattam bin Abdulaziz University', 'الجامعه السعوديه الالكترونيه': 'Saudi Electronic University', 'الكليه التقنيه': 'Technical College',
  'اداره اعمال': 'Business Administration', 'محاسبه': 'Accounting', 'قانون': 'Law', 'هندسه مدنيه': 'Civil Engineering', 'هندسه معماريه': 'Architectural Engineering', 'هندسه ميكانيكيه': 'Mechanical Engineering', 'هندسه كهربائيه': 'Electrical Engineering', 'هندسه زراعيه': 'Agricultural Engineering', 'زراعه': 'Agriculture', 'علوم حاسب': 'Computer Science', 'نظم معلومات': 'Information Systems', 'تسويق': 'Marketing', 'موارد بشريه': 'Human Resources', 'ماليه': 'Finance', 'تمريض': 'Nursing', 'لغه انجليزيه': 'English Language',
  'مهندس': 'Engineer', 'مهندس زراعي': 'Agricultural Engineer', 'مهندس مدني': 'Civil Engineer', 'مندوب مبيعات': 'Sales Representative', 'محاسب': 'Accountant', 'خدمه عملاء': 'Customer Service Representative', 'موظف استقبال': 'Receptionist', 'اداري': 'Administrative Assistant', 'مساعد اداري': 'Administrative Assistant', 'سكرتير': 'Secretary', 'مسوق': 'Marketer', 'كاشير': 'Cashier'
};
const M = { 'يناير': 'Jan', 'فبراير': 'Feb', 'مارس': 'Mar', 'ابريل': 'Apr', 'مايو': 'May', 'يونيو': 'Jun', 'يوليو': 'Jul', 'اغسطس': 'Aug', 'سبتمبر': 'Sep', 'اكتوبر': 'Oct', 'نوفمبر': 'Nov', 'ديسمبر': 'Dec' };
function word(v) {
  if (!AR.test(v || '')) return v; const k = n(v); if (D[k]) return D[k];
  const bank = require('./skillbank').BANK.find(b => n(b.ar) === k || n(b.ar) === 'ال' + k); if (bank) return bank.en;
  const m = k.match(/^(\S+)\s*(\d{4})$/); if (m && M[m[1]]) return `${M[m[1]]} ${m[2]}`;
  const d = k.match(/^(دبلوم|بكالوريوس|ماجستير|دكتوراه)\s+(?:في\s+)?(.+)$/); if (d) { const t = word(d[2]); if (!AR.test(t)) return /bachelor|master|diploma|\bb\.?sc|phd/i.test(t) ? t : `${D[d[1]]} in ${t}`; }
  const s = String(v).split(/\s*[،,]\s*/); if (s.length > 1) { const w = s.map(word); if (!w.some(x => AR.test(x))) return w.join(', '); }
  return v;
}
const map = (o, f) => (typeof o === 'string' ? f(o) : Array.isArray(o) ? o.map(x => map(x, f)) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, map(v, f)])) : o);
const quick = (cv) => map(cv, word);
const hasArabic = (cv) => AR.test(JSON.stringify(cv || {}));
const NAMES = { name: 'الاسم', title: 'المسمى', city: 'المدينة', summary: 'الملخص', experience: 'الخبرات', education: 'التعليم', skills: 'المهارات', certs: 'الدورات', languages: 'اللغات' };
const where = (cv) => Object.keys(NAMES).filter(k => hasArabic(cv[k])).map(k => NAMES[k]);
module.exports = { quick, hasArabic, where, word };
