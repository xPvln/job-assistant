'use strict';
/* UI for مساعد التوظيف. No innerHTML with user/site data: everything goes
   through textContent via the h() helper to prevent injection. */

const $app = document.getElementById('app');
let S = null;            // state from main
let step = 0;            // onboarding step
let tab = 'home';
let jobFilter = 'all';
let jobSearch = '';
let progress = { on: false, text: '', logs: [] };

const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const CITY_PRESETS = ['الرياض', 'جدة', 'مكة', 'المدينة', 'الدمام', 'الخبر', 'الخرج', 'الطائف', 'أبها', 'تبوك', 'بريدة', 'حائل', 'جازان', 'الأحساء', 'الجبيل', 'نجران'];
const STATUS = { retry: 'الجولة الجاية', applied: 'تم التقديم', needs_action: 'يحتاجك', skipped: 'تم التخطي', error: 'خطأ', replied: 'ردّوا', interview: 'مقابلة 🎉', rejected: 'اعتذروا', offer: 'عرض وظيفي 🎉' };

// Scrolling the page must never change a number the user typed.
document.addEventListener('wheel', () => { const a = document.activeElement; if (a && a.type === 'number') a.blur(); }, { passive: true });
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
function toast(msg) { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 3200); }
async function safe(fn, okMsg) { try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); return null; } }
async function refresh() { S = await window.api.getState(); render(); }

/* ---------- icons (static inline SVG, no data) ---------- */
const ICONS = {
  brief: ['r 2 7 20 14 2', 'M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16'],
  user: ['M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2', 'c 12 7 4'],
  search: ['c 11 11 7', 'm20 20-3.5-3.5'],
  file: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M8 13h8M8 17h5'],
  mail: ['r 2 4 20 16 2', 'm22 6-10 7L2 6'],
  globe: ['c 12 12 10', 'M2 12h20', 'M12 2a15 15 0 0 1 0 20a15 15 0 0 1 0-20'],
  clock: ['c 12 12 10', 'M12 6v6l4 2'],
  lock: ['r 4 11 16 10 2', 'M8 11V7a4 4 0 0 1 8 0v4'],
  home: ['M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z'],
  list: ['M9 6h12M9 12h12M9 18h12', 'M4 6h.01M4 12h.01M4 18h.01'],
  sliders: ['M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3', 'M1 14h6M9 8h6M17 16h6'],
  check: ['M20 6 9 17l-5-5'],
  alert: ['M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z', 'M12 9v4M12 17h.01'],
  send: ['m22 2-7 20-4-9-9-4z', 'M22 2 11 13'],
  play: ['M7 4.5v15l12-7.5z'],
  next: ['m15 18-6-6 6-6'],
  back: ['m9 18 6-6-6-6'],
  download: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm7 10 5 5 5-5', 'M12 15V3'],
  trash: ['M3 6h18', 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6', 'M10 11v6M14 11v6', 'M9 6V4h6v2'],
  heart: ['M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z'],
  shield: ['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z', 'm9 12 2 2 4-4'],
  key: ['c 7.5 15.5 4.5', 'm10.7 12.3 9.3-9.3M17 6l3 3M14 9l2 2'],
  ext: ['M15 3h6v6', 'M10 14 21 3', 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'],
  chat: ['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'],
  spark: ['M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z'],
  in: ['r 3 3 18 18 3', 'M8 10v7M8 7v.01M12 17v-4a2 2 0 0 1 4 0v4M12 10v7'],
  stop: ['r 6 6 12 12 2'],
  sheet: ['r 3 3 18 18 2', 'M3 9h18M3 15h18M9 3v18'],
  login: ['M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4', 'm10 17-5-5 5-5', 'M5 12h12']
};
function ic(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true');
  for (const d of ICONS[name] || []) {
    const p = d.split(' ');
    let el;
    if (p[0] === 'c') { el = document.createElementNS(NS, 'circle'); el.setAttribute('cx', p[1]); el.setAttribute('cy', p[2]); el.setAttribute('r', p[3]); }
    else if (p[0] === 'r') { el = document.createElementNS(NS, 'rect'); ['x', 'y', 'width', 'height', 'rx'].forEach((a, i) => el.setAttribute(a, p[i + 1])); }
    else { el = document.createElementNS(NS, 'path'); el.setAttribute('d', d); }
    s.append(el);
  }
  return s;
}
const logo = () => h('div', { class: 'logo' }, h('span', { class: 'mark' }, ic('brief')), 'مساعد التوظيف');
const box = (icon, cls, ...kids) => h('div', { class: 'box' + (cls ? ' ' + cls : '') }, ic(icon), h('div', { class: 'grow' }, ...kids));
const shead = (icon, title, cls) => h('div', { class: 'shead' + (cls ? ' ' + cls : '') }, ic(icon), h('h3', {}, title));

/* ---------- reusable inputs ---------- */
function chips(list, { placeholder, presets = [] }) {
  const wrap = h('div');
  const input = h('input', { type: 'text', placeholder });
  const chipBox = h('div', { class: 'chips', onclick: e => { if (e.target === chipBox) input.focus(); } });
  const draw = () => {
    chipBox.replaceChildren(...list.map((v, i) => h('span', { class: 'chip' }, v, h('button', { 'aria-label': 'حذف ' + v, title: 'حذف', onclick: () => { list.splice(i, 1); draw(); } }, '×'))), input);
  };
  const add = (v) => { v = v.trim(); if (v && !list.includes(v)) list.push(v); input.value = ''; draw(); input.focus(); };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ',' || e.key === '،') { e.preventDefault(); add(input.value); }
    else if (e.key === 'Backspace' && !input.value && list.length) { list.pop(); draw(); input.focus(); }
  });
  input.addEventListener('blur', () => input.value.trim() && add(input.value));
  draw();
  wrap.append(chipBox);
  if (presets.length) wrap.append(h('div', { class: 'presets' }, presets.map(p => h('button', { class: 'preset', onclick: () => add(p) }, '+ ' + p))));
  return wrap;
}
let fid = 0;
function field(label, control, hint) {
  const id = 'f' + (++fid);
  const target = control.matches?.('input,textarea,select') ? control : control.querySelector?.('input,textarea,select');
  if (target && !target.id) target.id = id;
  return h('div', { class: 'field' }, h('label', { for: target ? target.id : null }, label), control, hint && h('div', { class: 'hint' }, hint));
}
function sw(on, onchange, label) { const b = h('button', { class: 'switch' + (on ? ' on' : ''), role: 'switch', 'aria-checked': String(!!on), 'aria-label': label }); b.onclick = () => { on = !on; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); onchange(on); }; return b; }
const toggleRow = (title, desc, on, onchange) => h('div', { class: 'toggle' }, h('div', {}, h('b', {}, title), h('div', { class: 'small muted' }, desc)), sw(on, onchange, title));

/* ---------- forms (shared by onboarding and settings) ---------- */
function formProfile(p) {
  return [
    field('اسمك الكامل', h('input', { type: 'text', value: p.fullName, placeholder: 'مثل: محمد عبدالله الأحمد', oninput: e => p.fullName = e.target.value })),
    h('div', { class: 'row' },
      field('رقم الجوال', h('input', { type: 'tel', dir: 'ltr', value: p.phone, placeholder: '05xxxxxxxx', oninput: e => p.phone = e.target.value })),
      field('إيميلك', h('input', { type: 'email', dir: 'ltr', value: p.email, placeholder: 'name@example.com', oninput: e => p.email = e.target.value })))
  ];
}
function formTargets(p) {
  return [
    field('وش الوظايف اللي تبيها؟', chips(p.titles, { placeholder: 'اكتب المسمى واضغط Enter', presets: [] }),
      'اكتبها بالعربي والإنجليزي، مثل: مهندس زراعي، Landscape Engineer. في جدارات اكتب المسمى نفس ما هو مكتوب هناك.'),
    field('كلمات ما تبيها في المسمى', chips(p.exclude, { placeholder: 'مثل: مشرف', presets: ['مشرف', 'Supervisor', 'مدير', 'Manager', 'فني', 'مبيعات'] }),
      'أي إعلان مسماه فيه وحدة من هذي الكلمات بأتخطاه.'),
    field('شركات تبيني أتخطاها (اختياري)', chips(p.blocked = p.blocked || [], { placeholder: 'مثل: شركتك الحالية', presets: [] }), 'ما أقدّم لها أبداً. اكتب الاسم بالعربي وبالإنجليزي.'),
    field('المدن', chips(p.cities, { placeholder: 'اكتب المدينة أو اختر تحت', presets: CITY_PRESETS })),
    h('div', { class: 'row' },
      field('أقصى سنوات خبرة يطلبها الإعلان', h('input', { type: 'number', min: 0, max: 40, value: p.maxYears, oninput: e => p.maxYears = e.target.value }), 'إذا طلب أكثر من كذا أتخطاه.'),
      field('أقل راتب تقبله (ريال)', h('input', { type: 'number', min: 0, step: 500, value: p.minSalary, oninput: e => p.minSalary = e.target.value }), 'صفر = بدون حد. ينطبق بس إذا الإعلان ذكر الراتب.'))
  ];
}
function formMessage(p) {
  const cvLabel = h('b', {}, p.cvName || 'ما اخترت ملف للحين');
  const fileBox = h('div', { class: 'file' + (p.cvName ? ' has' : '') }, h('span', { class: 'fic' }, ic('file')),
    h('div', { class: 'grow' }, cvLabel, h('div', { class: 'small muted' }, 'PDF أو Word. ينحفظ في جهازك بس.')),
    h('button', { class: 'btn', onclick: async () => { const n = await safe(() => window.api.pickCv()); if (n) { p.cvName = n; cvLabel.textContent = n; fileBox.classList.add('has'); } } }, p.cvName ? 'غيّر الملف' : 'اختر ملف'));
  return [
    field('سيرتك الذاتية', fileBox),
    field('عنوان إيميل التقديم', h('input', { type: 'text', value: p.subjectTemplate, oninput: e => p.subjectTemplate = e.target.value }), '{title} = مسمى الوظيفة، {name} = اسمك'),
    field('نص رسالة التقديم', h('textarea', { value: p.bodyTemplate, oninput: e => p.bodyTemplate = e.target.value }), 'خلها قصيرة وطبيعية. {phone} = جوالك'),
  ];
}
function formMail(m) {
  const user = h('input', { type: 'email', dir: 'ltr', placeholder: 'you@gmail.com', value: m.user });
  const pass = h('input', { type: 'password', dir: 'ltr', placeholder: m.hasPass ? '•••• محفوظة' : 'xxxx xxxx xxxx xxxx', autocomplete: 'off' });
  const status = h('div', { class: 'status' + (m.hasPass ? ' ok' : ''), role: 'status' }, m.hasPass ? '✓ إيميلك مربوط وجاهز' : '');
  const setStatus = (t, cls) => { status.textContent = t; status.className = 'status' + (cls ? ' ' + cls : ''); };
  return [
    box('key', '',
      h('b', {}, 'ليش أحتاج هذا؟'),
      'عشان أرسل سيرتك من إيميلك أنت. ما أطلب كلمة مرورك الأصلية أبداً، بس «كلمة مرور تطبيقات» تقدر تلغيها متى ما بغيت.',
      h('ol', { class: 'steplist' },
        h('li', {}, 'فعّل التحقق بخطوتين في حساب قوقل', h('button', { class: 'btn sm', onclick: () => window.api.openLink('twostep') }, ic('ext'), 'افتح الإعدادات')),
        h('li', {}, 'سوّ «كلمة مرور تطبيقات» وسمّها «مساعد التوظيف»', h('button', { class: 'btn sm', onclick: () => window.api.openLink('apppass') }, ic('ext'), 'افتح الصفحة')),
        h('li', {}, 'انسخ الـ16 حرف والصقها تحت، واضغط «تحقق واحفظ»'))),
    h('div', { class: 'row' }, field('إيميل Gmail', user),
      field('كلمة مرور التطبيقات', pass)),
    h('div', { class: 'hint small muted' }, 'تنحفظ مشفّرة في جهازك، وما تروح إلا لـ Gmail نفسه.'),
    h('div', { class: 'field' }, h('button', { class: 'btn primary', onclick: async () => { setStatus('جاري التحقق…'); const ok = await safe(() => window.api.saveMail({ user: user.value, pass: pass.value })); if (ok) { setStatus('✓ تم الربط بنجاح', 'ok'); m.user = user.value; m.hasPass = true; pass.value = ''; } else setStatus('ما ضبط. تأكد من الإيميل وكلمة مرور التطبيقات.', 'bad'); } }, ic('check'), 'تحقق واحفظ'),
      status)
  ];
}
function formSources(src) {
  const rows = [
    ['jadarat', 'جدارات', 'تسجّل دخولك بنفاذ بنفسك، وأنا أقدّم على المناسب.'],
    ['jobsArab', 'وظائف العرب', 'أفرز الإعلانات، وإذا الإيميل مخفي تكشفه أنت بضغطة وأنا أرسل.'],
    ['mourjan', 'مرجان', 'أجمع لك الإعلانات المناسبة.'],
    ['workable', 'Workable', 'وظايف شركات، أغلبها بالإنجليزي، وأقدّم في نموذجها.'],
    ['linkedin', 'LinkedIn', 'أهم مصدر. إعداداته في خطوته الخاصة.'],
    ['google', 'قوقل', 'أدوّر على إعلانات فيها إيميل تقديم.'],
    ['x', 'X (تويتر)', 'أقرأ تغريدات التوظيف بس، ما أنشر شي. يحتاج تسجيل دخولك.']
  ];
  return [
    h('div', {}, rows.map(([k, t, d]) => toggleRow(t, d, src[k], v => src[k] = v))),
    (S.chromeStatus || {}).connected ? null : chromeBox('جدارات وLinkedIn يشتغلون من كروم حقك، عن طريق إضافة صغيرة مجانية.'),
    box('login', '', h('b', {}, 'تسجيل دخول جدارات'), 'يفتح لك جدارات في كروم. سجّل دخولك بنفاذ، وبعدها اضغط «قدّم الحين».',
      h('div', {}, h('button', { class: 'btn sm', onclick: () => safe(() => window.api.jadaratLogin()) }, ic('login'), 'سجّل دخول جدارات'))),
    box('login', '', h('b', {}, 'تسجيل دخول X'), 'إذا شغّلت X، سجّل دخولك مرة وحدة. البرنامج يقرأ بس.',
      h('div', {}, h('button', { class: 'btn sm', onclick: () => window.api.xLogin() }, ic('login'), 'سجّل دخول X')))
  ];
}

function formFacts(p) {
  const n = (k, min, max) => h('input', { type: 'number', min, max, value: p[k] ?? '', oninput: e => p[k] = e.target.value });
  return [
    h('div', { class: 'row' },
      field('سنوات خبرتك', n('yearsExp', 0, 50), 'تنكتب في أسئلة «كم سنة خبرة».'),
      field('فترة الإشعار (أيام)', n('noticeDays', 0, 180), 'صفر = أقدر أباشر فوراً.')),
    h('div', { class: 'row' },
      field('الجنسية', h('input', { type: 'text', value: p.nationality, placeholder: 'مثل: سعودي', oninput: e => p.nationality = e.target.value })),
      field('الراتب المتوقع (اختياري)', h('input', { type: 'number', min: 0, step: 500, value: p.expectedSalary, placeholder: 'فاضي = «قابل للتفاوض»', oninput: e => p.expectedSalary = e.target.value }), 'إذا تركته فاضي ما أكتب رقم أبداً.')),
    field('رابط حسابك في LinkedIn (اختياري)', h('input', { type: 'url', dir: 'ltr', value: p.linkedinUrl, placeholder: 'https://www.linkedin.com/in/…', oninput: e => p.linkedinUrl = e.target.value })),
    field('نبذة عنك', h('textarea', { value: p.about, placeholder: 'مثل: مهندس زراعي، 3 سنوات في مشاريع التشجير والري بالرياض…', oninput: e => p.about = e.target.value }), 'أستخدمها عشان أجاوب أسئلة النماذج وأكتب الرسائل.'),
    toggleRow('عندي شهادة بكالوريوس', '', !!p.degree, v => p.degree = v),
    toggleRow('مسجّل في هيئة المهندسين', '', !!p.sce, v => p.sce = v),
    toggleRow('عندي رخصة قيادة', '', !!p.driving, v => p.driving = v)
  ];
}
// Pairing with the user's own Chrome (used by LinkedIn and Jadarat).
function chromeBox(why, note = '') {
  const cs = S.chromeStatus || {};
  const code = h('code', { class: 'pair', dir: 'ltr' }, '••••••••');
  window.api.chromeToken().then(t => { code.textContent = t || '—'; });
  return box('in', cs.connected ? '' : 'warn', h('b', {}, cs.connected ? '✓ كروم متصل' : 'اربط كروم (مرة وحدة)'),
      why,
      cs.connected ? null : h('ol', { class: 'steplist' },
        h('li', {}, 'في كروم افتح صفحة الإضافات: اكتب chrome://extensions في شريط العنوان'),
        h('li', {}, 'شغّل «وضع المطوّر» فوق يمين'),
        h('li', {}, 'اضغط «تحميل إضافة غير مضغوطة» واختر مجلد الإضافة', h('button', { class: 'btn sm', onclick: () => safe(() => window.api.chromeFolder()) }, ic('ext'), 'افتح المجلد')),
        h('li', {}, 'اضغط أيقونة الإضافة في كروم والصق رمز الربط:')),
      h('div', { class: 'inrow' }, code,
        h('button', { class: 'btn sm', onclick: () => { navigator.clipboard.writeText(code.textContent).then(() => toast('انسخ ✓')); } }, 'انسخ الرمز'),
        h('button', { class: 'btn ghost sm', onclick: async () => { const t = await safe(() => window.api.chromeNewToken()); if (t) { code.textContent = t; toast('رمز جديد، الصقه في الإضافة'); } } }, 'رمز جديد')),
      h('div', { class: 'small muted' }, note + 'لما يشتغل، كروم يكتب فوق إن الإضافة «تتحكم في المتصفح»، هذا طبيعي.'));
}
function formLinkedIn(L) {
  const paused = L.pauseUntil && Date.parse(L.pauseUntil) > Date.now();
  return [
    box('alert', 'warn', h('b', {}, 'قبل ما تشغّل LinkedIn'), 'LinkedIn يمنع الأدوات الآلية في شروطه، وممكن يقيّد الحساب مؤقتاً. البرنامج يقدّم مثل الإنسان: يقرأ الإعلان، يحرّك الماوس، ويكتب حرف حرف، وينتظر دقايق بين كل تقديم، وما يشتغل بالليل، ويوقف 24 ساعة لحاله إذا LinkedIn طلب تحقق. بس ما فيه شي مضمون 100٪، والقرار لك.',
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!L.accepted, onchange: e => L.accepted = e.target.checked }), ' فهمت وأبي أشغّله على حسابي')),
    paused ? box('alert', 'warn inline', h('span', {}, 'LinkedIn موقوف للأمان لين ' + new Date(L.pauseUntil).toLocaleString('ar-SA')), ' ', h('button', { class: 'btn sm', onclick: async () => { await window.api.saveLinkedIn({ resume: true }); refresh(); } }, 'شغّله الحين')) : null,
    chromeBox('البرنامج يقدّم في LinkedIn من كروم حقك وبحسابك اللي مسجّل فيه، عن طريق إضافة صغيرة مجانية.', 'تأكد إنك مسجّل دخول في LinkedIn داخل كروم. '),
    toggleRow('قدّم على الوظايف (Easy Apply)', 'يعبّي النموذج ويرفع سيرتك ويرسل.', !!L.easyApply, v => L.easyApply = v),
    toggleRow('قدّم في مواقع الشركات', 'لما يكون زر «تقديم» يودّي لموقع الشركة. إذا الموقع يبي حساب أنبهك.', !!L.external, v => L.external = v),
    toggleRow('دوّر في منشورات التوظيف', 'وإذا فيها إيميل أرسل سيرتك.', !!S.sources.linkedinPosts, v => S.sources.linkedinPosts = v),
    toggleRow('تواصل مع الريكروترز', 'دعوات لمسؤولي التوظيف ومدراء مجالك في مدينتك، متباعدة. ما أضيف أحد من الشركات اللي تتخطاها.', !!L.connect, v => L.connect = v),
    toggleRow('سلّم على الريكروترز اللي قبلوا دعوتك', 'رسالة قصيرة وحدة لكل واحد: شكر، ومسماك، وعرض إرسال سيرتك. 3 في الجولة كحد أقصى.', !!L.greet, v => L.greet = v),
    toggleRow('شيك الرسائل', 'أنبهك إذا أحد كلمك وأجهّز لك رد.', !!L.inbox, v => L.inbox = v),
    toggleRow('رد على الرسائل لحالي', 'يحتاج مفتاح ذكاء. الأفضل تخليه مقفل وتراجع الرد بنفسك.', !!L.autoReply, v => L.autoReply = v),
    (() => {
      const u = h('input', { type: 'url', dir: 'ltr', placeholder: 'https://www.linkedin.com/jobs/view/…' });
      const out = h('div', { class: 'small muted', role: 'status' });
      return field('جرّب التقديم بدون إرسال', h('div', {}, h('div', { class: 'inrow' }, u,
        h('button', { class: 'btn sm', onclick: async () => {
          out.textContent = 'أجرّب في كروم… (ما برسل شي)';
          const r = await safe(() => window.api.testApply(u.value));
          if (!r) { out.textContent = ''; return; }
          const steps = (r.trace || []).map(t => `خطوة ${t.step}: عبّيت ${t.answered}${t.missing.length ? ' · ناقص: ' + t.missing.join('، ') : ''}`).join(' | ');
          out.textContent = (r.status === 'dry' ? '✓ النموذج تعبّى لين زر الإرسال وألغيته. التقديم شغّال. ' : (r.reason || r.status) + ' ') + steps;
        } }, 'جرّب')), out), 'حط رابط وظيفة فيها «التقديم السهل». يعبّي كل شي ويوقف قبل الإرسال.');
    })(),
    h('div', { class: 'row' },
      field('تقديمات LinkedIn باليوم', h('input', { type: 'number', min: 1, max: 30, value: L.applyDaily, oninput: e => { L.applyDaily = e.target.value; L.perRun = e.target.value; } })),
      field('دعوات تواصل باليوم', h('input', { type: 'number', min: 0, max: 15, value: L.connectDaily, oninput: e => { L.connectDaily = e.target.value; L.connectPerRun = e.target.value; } })))
  ];
}

function formAi() {
  const has = S.ai?.has || {};
  const inputs = {};
  const row = (k, name, hint) => {
    inputs[k] = h('input', { type: 'password', dir: 'ltr', autocomplete: 'off', placeholder: has[k] ? '•••• محفوظ' : 'الصق المفتاح هنا' });
    return field(name, h('div', { class: 'inrow' }, inputs[k], h('button', { class: 'btn sm', onclick: () => window.api.openLink(k) }, ic('ext'), 'طلّع مفتاح مجاني')), hint);
  };
  const status = h('div', { class: 'status', role: 'status' });
  return [
    box('spark', '', h('b', {}, 'الذكاء اختياري ومجاني'),
      'بدونه البرنامج يشتغل عادي بقوالب جاهزة. معه يكتب رسائل تقديم على مقاس كل وظيفة، ويجاوب أسئلة النماذج، ويجهّز الردود ويحسّن سيرتك.',
      h('div', { class: 'small muted' }, 'تقدر تحط أكثر من مفتاح: إذا واحد خلص أو تعطّل ينتقل للثاني لحاله، وإذا كلها وقفت يكمل بالقوالب. البرنامج ما يوقف أبداً.'),
      h('div', { class: 'small muted' }, 'ملاحظة خصوصية: لما يكتب، نص الإعلان ومعلوماتك المهنية تروح للخدمة اللي اخترتها.')),
    row('gemini', 'Google Gemini (مجاني)', 'من Google AI Studio بحساب قوقل.'),
    row('groq', 'Groq (مجاني)', 'احتياطي سريع.'),
    row('openrouter', 'OpenRouter (مجاني)', 'احتياطي ثاني.'),
    h('div', { class: 'field' }, h('button', { class: 'btn primary', onclick: async () => {
      status.textContent = 'أجرّب المفاتيح…'; status.className = 'status';
      const vals = Object.fromEntries(Object.entries(inputs).filter(([, i]) => i.value.trim()).map(([k, i]) => [k, i.value.trim()]));
      const r = await safe(() => window.api.saveAi(vals));
      if (!r) return;
      const ok = Object.entries(r).filter(([, v]) => v === 'ok').map(([k]) => k);
      status.textContent = ok.length ? '✓ شغّال: ' + ok.join('، ') : (Object.keys(r).length ? 'المفاتيح ما اشتغلت، تأكد منها' : 'انحفظ');
      status.className = 'status ' + (ok.length ? 'ok' : 'bad');
      Object.values(inputs).forEach(i => i.value = ''); refresh();
    } }, ic('check'), 'احفظ وجرّب'), status)
  ];
}
function formSchedule(sc) {
  const days = h('div', { class: 'days', role: 'group', 'aria-label': 'الأيام' }, DAYS.map((d, i) => { const b = h('button', { class: 'day' + (sc.days.includes(i) ? ' on' : ''), 'aria-pressed': String(sc.days.includes(i)) }, d); b.onclick = () => { const k = sc.days.indexOf(i); k >= 0 ? sc.days.splice(k, 1) : sc.days.push(i); b.classList.toggle('on'); b.setAttribute('aria-pressed', String(k < 0)); }; return b; }));
  return [
    field('أي أيام أقدّم لك؟', days),
    field('الساعة كم؟', h('input', { type: 'time', class: 'w-time', value: sc.time, oninput: e => sc.time = e.target.value }), 'إذا كان جهازك طافي وقتها، أقدّم أول ما تشغّله.'),
    toggleRow('شغّل البرنامج مع تشغيل الجهاز', 'يقعد جنب الساعة بهدوء بدون ما يزعجك.', sc.autoStart, v => sc.autoStart = v)
  ];
}

/* ---------- interview (chat, one question at a time) ---------- */
let iv = null; let ivBusy = false; let ivDraft = '';
let ivFailed = false;
async function ivLoad() { iv = await safe(() => window.api.ivGet()); ivFailed = !iv; render(); }
function interviewBox() {
  if (!iv && ivFailed) return [h('button', { class: 'btn', onclick: () => { ivFailed = false; render(); } }, 'ما قدرت أفتح الأسئلة، جرّب مرة ثانية')];
  if (!iv) { ivLoad(); return [h('p', { class: 'muted' }, 'لحظة…')]; }
  const run = async (fn) => { if (ivBusy) return; ivBusy = true; const r = await safe(fn); ivBusy = false; if (r) { iv = r; ivDraft = ''; } render(); };
  const n = iv.next;
  const bubble = (who, ...k) => h('div', { class: 'msgb ' + who }, ...k);
  const log = h('div', { class: 'chat', role: 'log', 'aria-live': 'polite' },
    bubble('bot', iv.readCv ? 'هلا! قرأت سيرتك وعبّيت اللي قدرت عليه. بأسألك سؤال سؤال، وأنت أكّد أو عدّل. كل ما فصّلت أكثر، صار تقديمي أقوى.' : 'هلا! بأتعرف عليك زين عشان أقدّم عنك صح. بأسألك سؤال سؤال، وكل ما فصّلت أكثر، صار تقديمي أقوى.'),
    iv.past.flatMap(x => [bubble('bot', x.text), h('div', { class: 'msgb me' }, h('span', {}, x.answer || 'تخطيته'), h('button', { class: 'edit', title: 'عدّل', 'aria-label': 'عدّل: ' + x.text, onclick: () => run(() => window.api.ivEdit(x.id)) }, 'عدّل'))]),
    n ? bubble('bot now', n.text, n.hint ? h('div', { class: 'small muted' }, n.hint) : null) : bubble('bot now', 'خلصنا! صرت أعرفك زين. تقدر تضغط «عدّل» على أي جواب متى ما بغيت.'));
  let form = null;
  if (n) {
    const send = (v) => run(() => window.api.ivAnswer(n.id, v));
    const skip = n.optional ? h('button', { class: 'btn ghost', type: 'button', onclick: () => send('') }, 'تخطّى') : null;
    if (n.kind === 'choice') form = h('div', { class: 'opts' }, n.options.map(o => h('button', { class: 'btn' + (n.value === o ? ' primary' : ''), type: 'button', onclick: () => send(o) }, o)), skip);
    else {
      const box = n.kind === 'long' ? h('textarea', { id: 'ivInput', 'aria-label': n.text, value: ivDraft || n.value }) : h('input', { id: 'ivInput', type: 'text', inputmode: n.kind === 'number' ? 'numeric' : null, 'aria-label': n.text, value: ivDraft || n.value });
      box.addEventListener('input', () => { ivDraft = box.value; });
      if (n.kind !== 'long') box.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); send(box.value); } });
      form = h('div', { class: 'ask' }, box, h('div', { class: 'opts' }, h('button', { class: 'btn primary', type: 'button', id: 'ivSend', onclick: () => send(box.value) }, n.value ? 'صح، التالي' : 'أرسل'), skip));
    }
  } else if (iv.ai && !iv.asked) {
    form = h('div', { class: 'opts' }, h('button', { class: 'btn', type: 'button', onclick: () => { toast('أفكر في أسئلة تخصك…'); run(() => window.api.ivMore()); } }, ic('spark'), 'اسألني أسئلة زيادة تخص مجالي'));
  }
  requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; document.getElementById('ivInput')?.focus({ preventScroll: true }); });
  return [log, form];
}
function viewMe() { return [h('div', { class: 'bar' }, h('div', {}, h('h1', {}, 'خلني أعرفك'), h('p', { class: 'muted' }, 'أجوبتك تنحفظ في جهازك، وأستخدمها في نماذج التقديم والرسائل والسيرة.'))), adQuestionsBox(), ...interviewBox()]; }

/* ---------- onboarding ---------- */
function welcome() {
  return [h('div', { class: 'welcome' },
    h('div', { class: 'big' }, ic('brief')),
    h('h1', {}, 'هلا بك في مساعد التوظيف'),
    h('p', { class: 'muted lead' }, 'جاوب على كم سؤال بسيط، وأنا أدوّر لك على الوظايف في LinkedIn وجدارات وغيرها، وأقدّم عنك، وأتابع ردود الشركات.'),
    h('div', { class: 'how' },
      h('div', {}, h('span', { class: 'n' }, '1'), h('b', {}, 'تعرّفني عليك'), h('span', {}, 'اسمك، الوظايف اللي تبيها، وسيرتك.')),
      h('div', {}, h('span', { class: 'n' }, '2'), h('b', {}, 'تختار الوقت'), h('span', {}, 'الأيام والساعة اللي أقدّم فيها.')),
      h('div', {}, h('span', { class: 'n' }, '3'), h('b', {}, 'أقدّم عنك'), h('span', {}, 'وإذا شي يحتاجك أنبهك.')))),
    box('shield', '', h('b', {}, 'خصوصيتك محفوظة'), 'كل معلوماتك وسيرتك تنحفظ مشفّرة في جهازك بس. ما فيه سيرفر، وما أحد يشوف بياناتك، حتى صاحب البرنامج.')];
}
function onboarding() {
  const p = S.profile, m = S.mail, src = S.sources, sc = S.schedule;
  const STEPS = [
    { body: welcome, next: 'يلا نبدأ' },
    { icon: 'user', title: 'معلوماتك', sub: 'تنكتب في رسائل التقديم.', body: () => formProfile(p), save: () => window.api.saveProfile(p), check: () => p.fullName.trim() && p.phone.trim() ? '' : 'اكتب اسمك وجوالك' },
    { icon: 'search', title: 'وش تدوّر عليه؟', sub: 'على هذي الشروط أفرز الإعلانات.', body: () => formTargets(p), save: () => window.api.saveProfile(p), check: () => p.titles.length ? '' : 'أضف مسمى وظيفي واحد على الأقل' },
    { icon: 'file', title: 'سيرتك ورسالتك', sub: 'هذا اللي يوصل للشركات.', body: () => formMessage(p), save: () => window.api.saveProfile(p), check: () => p.cvName ? '' : 'اختر ملف سيرتك' },
    { icon: 'spark', title: 'الذكاء (اختياري)', sub: 'معه أسألك أسئلة تخص مجالك وأكتب رسائل أقوى. تقدر تتخطاها.', body: () => formAi() },
    { icon: 'chat', title: 'خلني أعرفك', sub: 'أسئلة عن خبرتك وشغلك، وحدة وحدة.', body: () => interviewBox(), check: () => iv && iv.done ? '' : 'كمّل الأسئلة عشان أقدر أقدّم عنك', later: true },
    { icon: 'mail', title: 'اربط إيميلك', sub: 'تقدر تتخطاها الحين وترجع لها من الإعدادات.', body: () => formMail(m) },
    { icon: 'globe', title: 'وين أدوّر؟', sub: 'اختر المواقع اللي تبيني أدوّر فيها.', body: () => formSources(src), save: () => window.api.saveSources(src) },
    { icon: 'in', title: 'LinkedIn', sub: 'أقدّم وأدوّر وأتواصل بحسابك.', body: () => formLinkedIn(S.linkedin), save: async () => { await window.api.saveLinkedIn(S.linkedin); return window.api.saveSources(src); } },
    { icon: 'clock', title: 'متى أقدّم؟', sub: 'اختر الأيام والساعة.', body: () => formSchedule(sc), save: () => window.api.saveSchedule(sc), check: () => sc.days.length ? '' : 'اختر يوم واحد على الأقل', next: 'خلصنا، ابدأ' }
  ];
  const s = STEPS[step];
  const go = async (dir, skipCheck) => {
    if (dir > 0) {
      const err = !skipCheck && s.check && s.check(); if (err) return toast(err);
      if (s.save && !(await safe(s.save))) return;
      if (step === STEPS.length - 1) { await window.api.finishOnboarding(); tab = 'home'; return refresh(); }
    }
    step = Math.max(0, step + dir); iv = null; if (s.later) { const n = await window.api.getState(); Object.assign(S.profile, n.profile); } render();
    document.querySelector('.panel input, .panel button')?.focus({ preventScroll: true });
  };
  return h('div', { class: 'wizard' },
    h('div', { class: 'wtop' }, logo(), step > 0 ? h('span', { class: 'stepno' }, `الخطوة ${step} من ${STEPS.length - 1}`) : null),
    h('div', { class: 'steps', 'aria-hidden': 'true' }, STEPS.map((_, i) => h('span', { class: i <= step ? 'on' : '' }))),
    h('div', { class: 'panel' + (s.title ? '' : ' center') },
      s.title && h('div', { class: 'phead' }, h('span', { class: 'pic' }, ic(s.icon)), h('div', {}, h('h2', {}, s.title), s.sub && h('p', { class: 'muted' }, s.sub))),
      ...s.body()),
    h('div', { class: 'nav' },
      step > 0 ? h('button', { class: 'btn ghost', onclick: () => go(-1) }, ic('back'), 'رجوع') : h('span'),
      s.later && !(iv && iv.done) ? h('button', { class: 'btn ghost', onclick: () => go(1, true) }, 'أكمّلها بعدين') : null,
      h('button', { class: 'btn primary lg', onclick: () => go(1) }, s.next || 'التالي', step < STEPS.length - 1 ? ic('next') : ic('check'))));
}

const KIND = { title: 'العنوان', summary: 'الملخص', bullet: 'نقطة خبرة', skill: 'مهارة', skillList: 'المهارات' };
const changeList = (l) => h('div', { class: 'diffs' }, (l || []).map(c => h('div', { class: 'diff' }, h('span', { class: 'muted' }, KIND[c.kind] || ''), h('div', { dir: 'ltr', class: 'was' }, c.from), h('div', { dir: 'ltr', class: 'now' }, c.to))));

/* ---------- questions that came from job ads ---------- */
const GAP_AR = {"Customer Service":"خدمة العملاء","Customer Relations":"علاقات العملاء","Sales":"المبيعات","Business Development":"تطوير الأعمال","Marketing":"التسويق","Digital Marketing":"التسويق الرقمي","Social Media":"إدارة حسابات التواصل","Content Writing":"كتابة المحتوى","Cold Calling":"الاتصال البارد بالعملاء","Negotiation":"التفاوض","Field Sales":"المبيعات الميدانية","Cash Handling":"المحاسبة والكاش","Event Coordination":"تنسيق الفعاليات","Administrative Support":"الأعمال الإدارية","Data Entry":"إدخال البيانات","Records Management":"إدارة السجلات والملفات","Report Writing":"كتابة التقارير","Scheduling":"جدولة المواعيد","Human Resources":"الموارد البشرية","Recruitment":"التوظيف والاستقطاب","Payroll":"مسيرات الرواتب","GOSI & Qiwa":"التأمينات وقوى","Government Relations":"العلاقات الحكومية والتعقيب","Accounting":"المحاسبة","Invoicing":"الفواتير","VAT & Zakat":"الضريبة والزكاة","Budgeting":"إعداد الميزانيات","Procurement":"المشتريات","Inventory Control":"إدارة المخزون","Logistics":"الخدمات اللوجستية","Microsoft Excel":"Excel","Microsoft Office":"برامج Office","Power BI":"Power BI","Data Analysis":"تحليل البيانات","SQL":"SQL","Python":"Python","JavaScript":"JavaScript","SAP":"برنامج SAP","Oracle":"برنامج Oracle","Odoo":"برنامج Odoo","ERP Systems":"أنظمة ERP","Salesforce":"Salesforce","Technical Support":"الدعم الفني","Networking":"الشبكات","Cybersecurity":"الأمن السيبراني","Graphic Design":"التصميم الجرافيكي","AutoCAD":"AutoCAD","Revit":"Revit","Civil 3D":"Civil 3D","SketchUp":"SketchUp","GIS":"نظم المعلومات الجغرافية GIS","Primavera P6":"Primavera P6","MS Project":"MS Project","Project Management":"إدارة المشاريع","Project Coordination":"تنسيق المشاريع","Site Supervision":"الإشراف على المواقع","Quality Control":"ضبط الجودة","HSE Compliance":"السلامة والصحة المهنية","Shop Drawings":"المخططات التنفيذية","Quantity Surveying":"حصر الكميات","Preventive Maintenance":"الصيانة الوقائية","Operation & Maintenance":"التشغيل والصيانة","Irrigation Systems":"أنظمة الري","Landscape Maintenance":"صيانة وتنسيق الحدائق","Softscape":"أعمال الزراعة (Softscape)","Hardscape":"أعمال Hardscape","Pest Control":"مكافحة الآفات","Fertilization":"التسميد","Greenhouse Management":"البيوت المحمية","Food Safety":"سلامة الغذاء","Teaching":"التدريس","Training":"التدريب","Nursing Care":"التمريض","Driving License":"رخصة قيادة","Team Leadership":"قيادة الفريق","Teamwork":"العمل ضمن فريق","Communication":"مهارات التواصل","Problem Solving":"حل المشكلات","Time Management":"إدارة الوقت","Presentation Skills":"العروض التقديمية"};
const adQuestions = () => ({ gaps: Object.entries(S.profile.gaps || {}).sort((a, b) => b[1] - a[1]).slice(0, 8), asks: (S.profile.asks || []).slice().sort((a, b) => b.n - a.n).slice(0, 12) });
function adQuestionsBox() {
  const { gaps, asks } = adQuestions(); if (!gaps.length && !asks.length) return null;
  const after = async (fn, msg) => { if (await safe(fn)) { toast(msg); await refresh(); } };
  return h('div', { class: 'section' }, shead('search', 'أسئلة طلعت من الإعلانات'),
    h('p', { class: 'small muted' }, 'الإعلانات تطلب هذي الأشياء وما لقيتها في سيرتك ولا أجوبتك. جاوب مرة وحدة، وأستخدمها في النماذج وفي السيرة. لا تقول «نعم» إلا إذا صح.'),
    ...gaps.map(([k, n]) => { const d = h('input', { type: 'text', placeholder: 'تفاصيل (اختياري): وين استخدمتها؟' }); return h('div', { class: 'q' }, h('div', {}, h('b', {}, k === 'Driving License' ? 'عندك رخصة قيادة؟' : `عندك خبرة في ${GAP_AR[k] || k}؟`), h('span', { class: 'small muted' }, ` طلبها ${n === 1 ? 'إعلان' : n === 2 ? 'إعلانين' : n <= 10 ? n + ' إعلانات' : n + ' إعلان'}`)), h('div', { class: 'inrow' }, d, h('button', { class: 'btn sm primary', onclick: () => after(() => window.api.gapAnswer(k, true, d.value), 'سجّلتها لك') }, 'نعم'), h('button', { class: 'btn sm', onclick: () => after(() => window.api.gapAnswer(k, false, ''), 'تمام، ما بأذكرها') }, 'لا'))); }),
    ...asks.map(a => { const box = a.options && a.options.length ? null : h('input', { type: 'text', placeholder: 'جوابك' }); const say = (v) => after(() => window.api.askAnswer(a.k, v), 'حفظت جوابك، وبأرجع أقدّم'); return h('div', { class: 'q' }, h('b', { dir: 'auto' }, a.q), box ? h('div', { class: 'inrow' }, box, h('button', { class: 'btn sm primary', onclick: () => box.value.trim() ? say(box.value) : toast('اكتب جوابك') }, 'احفظ')) : h('div', { class: 'opts' }, a.options.map(o => h('button', { class: 'btn sm', onclick: () => say(o) }, o))), h('button', { class: 'btn ghost sm', onclick: () => after(() => window.api.askAnswer(a.k, ''), 'شلته') }, 'تجاهل')); }));
}

/* ---------- dashboard ---------- */
function jobItem(j) {
  const acts = [];
  if (j.status === 'needs_action' && j.action === 'reveal') acts.push(h('button', { class: 'btn primary sm', onclick: async () => { toast('افتح «عرض بيانات الاتصال» وحل التحقق، والباقي علي'); const r = await safe(() => window.api.revealJob(j.id)); if (r?.applied) toast('✅ قدّمت على ' + r.email); refresh(); } }, ic('send'), 'اكشف وقدّم'));
  if (j.url && j.status !== 'applied') acts.push(h('button', { class: 'btn sm', onclick: () => window.api.openJob(j.id) }, ic('ext'), 'افتح الإعلان'));
  if (j.status === 'needs_action') {
    acts.push(h('button', { class: 'btn sm', onclick: async () => { await window.api.markJob(j.id, 'applied'); refresh(); } }, 'قدّمت بنفسي'));
    acts.push(h('button', { class: 'btn ghost sm', onclick: async () => { await window.api.markJob(j.id, 'skipped'); refresh(); } }, 'تجاهل'));
  }
  if (j.cvSent) acts.push(h('button', { class: 'btn ghost sm', onclick: () => safe(() => window.api.jobCv(j.id)) }, ic('file'), 'السيرة المرسلة'));
  const date = (j.appliedAt || j.seenAt || '').slice(0, 10);
  return h('div', { class: 'item ' + j.status },
    h('div', { class: 'grow' },
      h('div', { class: 't' }, j.title || '—'),
      h('div', { class: 'm' }, [j.company, j.city, j.source, date].filter(Boolean).join(' · ')),
      j.reason && h('div', { class: 'm why' }, j.reason),
      j.followedUpAt && h('div', { class: 'm why' }, 'أرسلت متابعة ' + j.followedUpAt.slice(0, 10)),
      j.cvSent && h('details', { class: 'small muted' }, h('summary', {}, 'السيرة تعدّلت على مقاس الوظيفة'), changeList(j.cvChanges))),
    h('div', { class: 'side2' },
      h('span', { class: 'badge ' + j.status }, STATUS[j.status] || j.status),
      acts.length ? h('div', { class: 'acts' }, acts) : null));
}

function updateBox() {
  const u = S.update || {};
  if (u.status !== 'ready' && u.status !== 'manual') return null;
  return box('spark', 'inline', h('span', {}, `نزلت نسخة جديدة ${u.version}` + (u.status === 'manual' ? ': حمّل ملف الماك من الصفحة.' : '. بياناتك تبقى مثل ما هي.')), ' ',
    h('button', { class: 'btn primary sm', onclick: () => safe(() => window.api.installUpdate()) }, u.status === 'manual' ? 'افتح صفحة التحميل' : 'حدّث الحين'));
}
function viewHome() {
  const jobs = Object.values(S.jobs);
  const applied = jobs.filter(j => j.status === 'applied').length;
  const needs = jobs.filter(j => j.status === 'needs_action').length;
  const last = S.runs[0];
  const next = S.nextRun ? new Date(S.nextRun).toLocaleString('ar-SA', { weekday: 'long', hour: 'numeric', minute: '2-digit' }) : '—';
  const needList = jobs.filter(j => j.status === 'needs_action').slice(0, 5);
  const newReplies = (S.replies || []).filter(r => !r.handled).length;
  const busy = S.running || progress.on;
  return [
    h('div', { class: 'bar' }, h('div', {}, h('h1', {}, 'هلا ' + (S.profile.fullName.split(' ')[0] || '')), h('p', { class: 'muted' }, 'الجولة الجاية: ' + next)),
      busy ? h('button', { class: 'btn lg', onclick: async () => { await window.api.stopRun(); toast('بوقف بعد الخطوة الحالية'); } }, ic('stop'), 'وقّف')
        : h('button', { class: 'btn primary lg', onclick: async () => { await window.api.runNow(); progress = { on: true, text: 'بدأت الجولة…', logs: [] }; render(); } }, 'قدّم الحين', ic('play'))),
    updateBox(),
    progressBox(),
    !busy && last?.notes?.length ? box('alert', '', h('b', {}, 'ملاحظات آخر جولة'), ...last.notes.slice(-5).map(n => h('div', { class: 'small' }, n))) : null,
    !S.profile.interview?.done ? box('user', 'inline', h('span', {}, 'جاوب على أسئلتي عن خبرتك عشان تصير تقديماتك أقوى.'), ' ', h('button', { class: 'btn sm', onclick: () => { tab = 'me'; render(); } }, S.profile.interview ? 'كمّل الأسئلة' : 'نبدأ')) : null,
    (() => { const q = adQuestions(); const n = q.gaps.length + q.asks.length; return n ? box('search', 'inline', h('span', {}, `عندي ${n === 1 ? 'سؤال' : n === 2 ? 'سؤالين' : n <= 10 ? n + ' أسئلة' : n + ' سؤال'} من الإعلانات، جوابك يقوّي تقديمك.`), ' ', h('button', { class: 'btn sm', onclick: () => { tab = 'me'; render(); } }, 'جاوب')) : null; })(),
    S.profile.cvMade && !S.profile.cvOrig ? box('file', 'warn inline', h('span', {}, 'السيرة اللي تنرسل الحين صنعها البرنامج. إذا عندك ملف سيرتك الأصلي ارفعه، والبرنامج يرسله مثل ما هو.'), ' ', h('button', { class: 'btn sm', onclick: () => { tab = 'cv'; render(); } }, 'ارفع سيرتي')) : null,
    S.profile.phone && !/^(?:\+?966|00966|0)?5\d{8}$/.test(S.profile.phone.replace(/[\s()-]/g, '')) ? box('alert', 'warn inline', h('span', {}, 'رقم جوالك المسجّل ', h('bdi', {}, S.profile.phone), ' شكله ناقص أو غلط.'), ' ', h('button', { class: 'btn sm', onclick: () => { tab = 'settings'; render(); } }, 'عدّله')) : null,
    S.sources.jadarat && S.jadaratSignedIn === false && (S.chromeStatus || {}).connected ? box('login', 'warn inline', h('span', {}, 'جدارات تحتاج تسجيل دخولك عشان أقدّم فيها.'), ' ', h('button', { class: 'btn sm', onclick: () => safe(() => window.api.jadaratLogin()) }, 'سجّل دخول')) : null,
    (S.sources.jadarat || (S.sources.linkedin && S.linkedin.accepted)) && !(S.chromeStatus || {}).connected ? box('in', 'warn inline', h('span', {}, 'إضافة كروم مو متصلة: افتح كروم عشان أقدّم في LinkedIn وجدارات.'), ' ', h('button', { class: 'btn sm', onclick: () => { tab = 'settings'; render(); } }, 'الإعدادات')) : null,
    S.sources.linkedin && S.linkedin.accepted && (S.chromeStatus || {}).connected && S.linkedinSignedIn === false ? box('in', 'warn inline', h('span', {}, 'سجّل دخولك في LinkedIn داخل كروم.')) : null,
    S.sources.linkedin && !S.linkedin.accepted ? box('in', 'warn inline', h('span', {}, 'LinkedIn مقفل لين توافق على التنبيه في الإعدادات.'), ' ', h('button', { class: 'btn sm', onclick: () => { tab = 'settings'; render(); } }, 'الإعدادات')) : null,
    (S.runs[0]?.loginNeeded || []).includes('X') ? box('login', 'warn inline', h('span', {}, 'X يحتاج تسجيل دخولك.'), ' ', h('button', { class: 'btn sm', onclick: () => window.api.xLogin() }, 'سجّل دخول')) : null,
    !S.mail.hasPass ? box('mail', 'warn inline', h('span', {}, 'إيميلك مو مربوط، فما أقدر أرسل سيرتك.'), ' ', h('button', { class: 'btn sm', onclick: () => { tab = 'settings'; render(); } }, 'اربطه الحين')) : null,
    h('div', { class: 'cards' },
      h('div', { class: 'card' }, h('span', { class: 'cic' }, ic('send')), h('div', {}, h('div', { class: 'k' }, 'قدّمت على'), h('div', { class: 'v' }, applied))),
      h('div', { class: 'card' + (needs ? ' warn' : '') }, h('span', { class: 'cic' }, ic('alert')), h('div', {}, h('div', { class: 'k' }, 'تحتاجك'), h('div', { class: 'v' }, needs))),
      h('div', { class: 'card' + (newReplies ? ' warn' : '') }, h('span', { class: 'cic' }, ic('chat')), h('div', {}, h('div', { class: 'k' }, 'ردود جديدة'), h('div', { class: 'v' }, newReplies))),
      h('div', { class: 'card' }, h('span', { class: 'cic' }, ic('clock')), h('div', {}, h('div', { class: 'k' }, 'آخر جولة'), h('div', { class: 'v sm' }, last ? `قدّمت على ${last.applied}` : 'ما صارت للحين'), last ? h('div', { class: 'k' }, new Date(last.at).toLocaleDateString('ar-SA', { calendar: 'gregory', weekday: 'long', day: 'numeric', month: 'numeric' })) : null))),
    shead('alert', needs ? `يحتاجك (${needs})` : 'يحتاجك', needs ? 'warn' : ''),
    needList.length ? h('div', { class: 'list' }, needList.map(jobItem),
      needs > needList.length ? h('button', { class: 'btn ghost', onclick: () => { tab = 'jobs'; jobFilter = 'needs_action'; render(); } }, 'شوف الكل', ic('next')) : null)
      : emptyState('ما فيه شي يحتاجك الحين', 'أكمل شغلي، وإذا احتجتك بتلقاه هنا.')
  ];
}
function emptyState(title, sub) { return h('div', { class: 'empty' }, h('div', { class: 'eic' }, ic('check')), h('b', {}, title), sub); }

function progressBox() {
  if (!progress.on && !S.running) return null;
  return h('div', { class: 'progress', role: 'status' }, h('span', { class: 'spin' }),
    h('div', { class: 'grow' }, h('div', { class: 't' }, progress.text || 'جاري التقديم…'),
      progress.logs.length ? h('div', { class: 'small muted' }, progress.logs.slice(-3).join(' · ')) : null));
}

function viewJobs() {
  const all = Object.values(S.jobs).sort((a, b) => (b.appliedAt || b.seenAt || '').localeCompare(a.appliedAt || a.seenAt || ''));
  const q = jobSearch.trim().toLowerCase();
  const match = j => !q || [j.title, j.company, j.city, j.source, j.email].join(' ').toLowerCase().includes(q);
  const list = all.filter(j => (jobFilter === 'all' || j.status === jobFilter) && match(j));
  const f = (k, t) => h('button', { class: 'btn sm' + (jobFilter === k ? ' on' : ''), 'aria-pressed': String(jobFilter === k), onclick: () => { jobFilter = k; render(); } }, `${t} (${k === 'all' ? all.length : all.filter(j => j.status === k).length})`);
  const search = h('input', { type: 'search', class: 'search', placeholder: 'ابحث بالمسمى أو الشركة أو المدينة', value: jobSearch, 'aria-label': 'بحث',
    oninput: e => { jobSearch = e.target.value; const pos = e.target.selectionStart; render(); const el = document.querySelector('input.search'); if (el) { el.focus(); el.setSelectionRange(pos, pos); } } });
  return [
    h('div', { class: 'bar' }, h('h1', {}, 'الوظايف'),
      h('div', { class: 'acts' },
        h('button', { class: 'btn primary', onclick: () => safe(() => window.api.openExcel()) }, ic('sheet'), 'افتح ملف Excel'),
        h('button', { class: 'btn', onclick: () => safe(() => window.api.exportXlsx(), 'تم الحفظ') }, ic('download'), 'احفظ نسخة'))),
    S.excel?.auto ? h('p', { class: 'small muted' }, 'ملف Excel يتحدّث لحاله بعد كل جولة، وتلقاه في: المستندات ← مساعد التوظيف ← تقديماتي.xlsx') : null,
    h('div', { class: 'filters' }, f('all', 'الكل'), f('applied', 'تم التقديم'), f('needs_action', 'يحتاجك'), f('interview', 'مقابلات'), f('replied', 'ردّوا'), f('rejected', 'اعتذروا'), f('skipped', 'تم التخطي'), f('error', 'أخطاء')),
    all.length ? search : null,
    list.length ? h('div', { class: 'list' }, list.slice(0, 300).map(jobItem))
      : emptyState(all.length ? 'ما فيه شي هنا' : 'ما فيه وظايف للحين', all.length ? 'جرّب تصنيف ثاني أو كلمة ثانية.' : 'أول جولة بتطلع النتايج هنا.')
  ];
}


function replyItem(r) {
  const ta = h('textarea', { value: r.draft || '', placeholder: 'اكتب ردك هنا…' });
  const kindLbl = { interview: 'مقابلة 🎉', rejection: 'اعتذار', offer: 'عرض وظيفي 🎉', info: 'رد' }[r.kind] || 'رد';
  return h('div', { class: 'item reply' + (r.handled ? ' done' : '') },
    h('div', { class: 'grow' },
      h('div', { class: 't' }, (r.channel === 'linkedin' ? 'LinkedIn · ' : 'إيميل · ') + (r.from || '—')),
      h('div', { class: 'm' }, [r.subject, (r.date || '').slice(0, 10)].filter(Boolean).join(' · ')),
      h('div', { class: 'msg' }, (r.text || '').slice(0, 900)),
      r.kind === 'rejection' ? null : field(r.sent ? 'ردك (انرسل ✓)' : r.channel === 'email' && r.draft ? 'مسودة الرد (محفوظة بعد في مسودات Gmail)' : 'ردك', ta),
      r.kind === 'rejection' ? null : h('div', { class: 'acts' },
        h('button', { class: 'btn sm', onclick: async () => { const d = await safe(() => window.api.draftReply(r.id)); if (d) { ta.value = d; } } }, ic('spark'), 'اكتب لي رد'),
        h('button', { class: 'btn primary sm', onclick: async () => { if (await safe(() => window.api.sendReply(r.id, ta.value), '✅ انرسل الرد')) refresh(); } }, ic('send'), 'أرسل'),
        r.url ? h('button', { class: 'btn ghost sm', onclick: () => safe(() => window.api.replyOpen(r.id)) }, ic('ext'), 'افتح المحادثة') : null)),
    h('div', { class: 'side2' }, h('span', { class: 'badge ' + (r.kind === 'rejection' ? 'skipped' : r.kind === 'info' ? 'needs_action' : 'applied') }, kindLbl),
      r.handled ? null : h('button', { class: 'btn ghost sm', onclick: async () => { await window.api.replyDone(r.id); refresh(); } }, ic('check'), 'تم')));
}
function viewReplies() {
  const list = (S.replies || []);
  return [
    h('div', { class: 'bar' }, h('h1', {}, 'الردود'), h('p', { class: 'muted' }, 'ردود الشركات من إيميلك ورسائل LinkedIn.')),
    list.length ? h('div', { class: 'list' }, list.slice(0, 100).map(replyItem)) : emptyState('ما فيه ردود للحين', 'أشيك إيميلك ورسائل LinkedIn في كل جولة، وأول ما يجي رد بتلقاه هنا وأنبهك.')
  ];
}


let liProf = null; let liProfBusy = false; let liProfLog = [];
function liProfileSection() {
  const P = S.profile;
  const out = h('div');
  const draw = () => {
    if (!liProf) {
      out.replaceChildren(
        h('p', { class: 'small muted' }, 'أفحص بروفايلك كامل من كروم حقك وأعطيك تقرير: وش ناقص، وش غلط، وكيف ينحل. وبعدها أعبّي لك العنوان والنبذة والخبرات ومهامها والتعليم والمهارات واللغات والصورة والغلاف. ما أغيّر شي إلا اللي توافق عليه.'),
        h('button', { class: 'btn primary', disabled: liProfBusy, onclick: async () => { liProfBusy = true; draw(); toast('أقرأ بروفايلك من كروم… (دقيقتين تقريباً)'); const r = await safe(() => window.api.liProfRead()); liProfBusy = false; if (r) { liProf = { ...r, plan: { headline: r.suggestions.headline, about: r.suggestions.about, skills: [...r.suggestions.skills], photo: false, banner: false, useHeadline: true, useAbout: !!r.suggestions.about, off: new Set() } }; } draw(); } }, ic('in'), liProfBusy ? 'أقرأ بروفايلك…' : 'افحص حسابي'));
      return;
    }
    const pl = liProf.plan, cur = liProf.current;
    const auditBox = h('ul', { class: 'audit' }, liProf.audit.map(a => h('li', { class: a.ok ? 'ok' : 'bad' }, h('b', {}, (a.ok ? '✓ ' : '✗ ') + a.title), a.ok ? null : h('div', { class: 'small muted' }, a.tip), !a.ok && a.manual && a.link ? h('button', { class: 'btn ghost sm', onclick: () => window.api.openLink(a.link) }, ic('ext'), 'افتح المكان') : null)));
    const M = liProf.missing || {}; const pick = (k, i, t, d) => { const id = k + i; return toggleRow(t, d, !pl.off.has(id), v => v ? pl.off.delete(id) : pl.off.add(id)); }; const chosen = (k) => (M[k] || []).filter((_, i) => !pl.off.has(k + i));
    const adds = [...(M.experience || []).map((e, i) => pick('experience', i, `خبرة: ${e.role} في ${e.company}`, `${e.from} – ${e.to}`)), ...(M.describe || []).map((e, i) => pick('describe', i, `مهام: ${e.role} في ${e.company}`, ((n) => (n === 1 ? 'نقطة' : n === 2 ? 'نقطتين' : n + ' نقاط'))(e.text.split('\n').length) + ' من سيرتك')), ...(M.education || []).map((e, i) => pick('education', i, 'تعليم: ' + e.school, e.degree)), ...(M.languages || []).map((e, i) => pick('languages', i, 'لغة: ' + e.name, '')), ...(M.certifications || []).map((e, i) => pick('certifications', i, 'شهادة: ' + e.name, e.issuer))];
    const head = h('textarea', { class: 'short', value: pl.headline, oninput: e => pl.headline = e.target.value });
    const about = h('textarea', { value: pl.about, oninput: e => pl.about = e.target.value });
    const skillsBox = h('div', {}, chips(pl.skills, { placeholder: 'أضف مهارة واضغط Enter', presets: liProf.suggestions.maybe || [] }));
    // photo editor
    const cv = h('canvas', { width: 400, height: 400, class: 'photoCanvas' });
    let img = null; const st = { zoom: 1, dy: 0, dx: 0, light: 1.05 };
    const render = () => { const c = cv.getContext('2d'); c.fillStyle = '#0f1519'; c.fillRect(0, 0, 400, 400); if (!img) return; const sz = Math.min(img.width, img.height) / st.zoom; const sx = (img.width - sz) / 2 + st.dx * (img.width - sz) / 2; const sy = (img.height - sz) / 2 + st.dy * (img.height - sz) / 2; c.filter = `brightness(${st.light}) contrast(1.05) saturate(1.05)`; c.drawImage(img, Math.max(0, sx), Math.max(0, sy), sz, sz, 0, 0, 400, 400); c.filter = 'none'; };
    const file = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', class: 'hide', onchange: e => { const f = e.target.files[0]; if (!f) return; if (f.size > 15e6) return toast('الصورة كبيرة'); const r = new FileReader(); r.onload = () => { img = new Image(); img.onload = render; img.src = r.result; }; r.readAsDataURL(f); } });
    const slider = (label, key, min, max, step) => field(label, h('input', { type: 'range', min, max, step, value: st[key], oninput: e => { st[key] = Number(e.target.value); render(); } }));
    const savePhoto = async () => { if (!img) return toast('اختر صورة أول'); const big = h('canvas', { width: 800, height: 800 }); const c = big.getContext('2d'); const sz = Math.min(img.width, img.height) / st.zoom; const sx = (img.width - sz) / 2 + st.dx * (img.width - sz) / 2; const sy = (img.height - sz) / 2 + st.dy * (img.height - sz) / 2; c.filter = `brightness(${st.light}) contrast(1.05) saturate(1.05)`; c.drawImage(img, Math.max(0, sx), Math.max(0, sy), sz, sz, 0, 0, 800, 800); if (await safe(() => window.api.liProfSavePhoto(big.toDataURL('image/jpeg', 0.92), 'photo'), 'انحفظت الصورة')) { pl.photo = true; draw(); } };
    // banner
    const bn = h('canvas', { width: 1584, height: 396, class: 'bannerCanvas' });
    const t1 = (P.titles.find(x => /[a-z]/i.test(x)) || P.titles[0] || '');
    const drawBanner = () => { const c = bn.getContext('2d'); const g = c.createLinearGradient(0, 0, 1584, 396); g.addColorStop(0, '#0a5c51'); g.addColorStop(1, '#14201e'); c.fillStyle = g; c.fillRect(0, 0, 1584, 396); c.fillStyle = 'rgba(43,179,163,0.18)'; for (let i = 0; i < 6; i++) { c.beginPath(); c.arc(1300 + i * 40, 80 + i * 30, 120 - i * 12, 0, Math.PI * 2); c.fill(); } c.fillStyle = '#fff'; c.font = '700 64px Segoe UI, Tahoma, sans-serif'; c.textAlign = 'right'; c.fillText(t1, 1500, 230); c.font = '400 34px Segoe UI, Tahoma, sans-serif'; c.fillStyle = '#cfe9e5'; c.fillText(((liProf.suggestions.skills || []).slice(0, 3).join('  •  ')) || (P.cities[0] || ''), 1500, 290); };
    drawBanner();
    const saveBanner = async () => { if (await safe(() => window.api.liProfSavePhoto(bn.toDataURL('image/jpeg', 0.9), 'banner'), 'انحفظ الغلاف')) { pl.banner = true; draw(); } };
    const runApply = async () => {
      const plan = { headline: pl.useHeadline ? pl.headline : '', about: pl.useAbout ? pl.about : '', skills: pl.skills, photo: pl.photo, banner: pl.banner, experience: chosen('experience'), describe: chosen('describe'), education: chosen('education'), languages: chosen('languages'), certifications: chosen('certifications') };
      if (!plan.headline && !plan.about && !plan.skills.length && !plan.photo && !plan.banner && !plan.experience.length && !plan.describe.length && !plan.education.length && !plan.languages.length && !plan.certifications.length) return toast('ما اخترت شي');
      liProfBusy = true; liProfLog = []; draw(); toast('أطبّق في كروم… خلّ كروم مفتوح');
      const r = await safe(() => window.api.liProfApply(plan));
      liProfBusy = false; if (r) liProfLog = r.map(x => (x.ok ? '✓ ' : '✗ ') + x.name + (x.error ? ' — ' + x.error : '')); draw();
    };
    out.replaceChildren(...[
      shead('alert', 'تقرير حسابك'), liProf.score != null ? h('div', { class: 'score' }, h('b', {}, liProf.score + '٪'), h('span', { class: 'muted' }, liProf.score >= 85 ? ' حسابك قوي، باقي لمسات.' : liProf.score >= 60 ? ' حسابك زين، والنواقص هذي تفرق معك.' : ' حسابك يحتاج شغل، ابدأ بأول النقاط.')) : null, auditBox,
      liProf.suggestions.tips?.length ? h('ul', { class: 'tips' }, liProf.suggestions.tips.map(x => h('li', {}, x))) : null,
      shead('spark', 'التعديلات المقترحة (عدّل عليها وأشّر اللي تبيه)'),
      toggleRow('غيّر العنوان', 'الحالي: ' + (cur.headline || '—'), pl.useHeadline, v => pl.useHeadline = v), field('العنوان الجديد', head),
      toggleRow('غيّر النبذة', 'الحالية: ' + ((cur.about || '—').slice(0, 120)) + '…', pl.useAbout, v => pl.useAbout = v), field('النبذة الجديدة', about),
      field('مهارات أضيفها (' + pl.skills.length + ')', skillsBox, 'عندك الحين: ' + (cur.skills.join('، ') || 'ولا وحدة') + '. الأزرار اللي تحت مهارات مطلوبة في مجالك: اضغط اللي تعرفه فعلاً.'),
      adds.length ? shead('brief', 'أضيفها لحسابك من سيرتك') : null, ...adds,
      shead('user', 'الصورة الشخصية'),
      h('div', { class: 'photoRow' }, cv, h('div', { class: 'grow' },
        h('button', { class: 'btn sm', onclick: () => file.click() }, ic('file'), 'اختر صورة'), file,
        slider('تكبير', 'zoom', 1, 2.5, 0.05), slider('فوق / تحت', 'dy', -1, 1, 0.02), slider('يمين / يسار', 'dx', -1, 1, 0.02), slider('الإضاءة', 'light', 0.8, 1.4, 0.02),
        h('div', { class: 'small muted' }, 'نصيحة: وجهك ياخذ تقريباً 60٪ من الصورة، خلفية سادة، ولبس رسمي.'),
        h('button', { class: 'btn', onclick: savePhoto }, ic('check'), pl.photo ? '✓ جاهزة، احفظ من جديد' : 'اعتمد الصورة'))),
      shead('sheet', 'صورة الغلاف'), bn,
      h('button', { class: 'btn', onclick: saveBanner }, ic('check'), pl.banner ? '✓ جاهز' : 'اعتمد الغلاف'),
      h('div', { class: 'acts' },
        h('button', { class: 'btn primary', disabled: liProfBusy, onclick: runApply }, ic('in'), liProfBusy ? 'أطبّق…' : 'طبّق التعديلات على حسابي'),
        h('button', { class: 'btn ghost', onclick: () => { liProf = null; draw(); } }, 'افحص من جديد')),
      liProfLog.length ? h('ul', { class: 'tips' }, liProfLog.map(x => h('li', {}, x))) : null].filter(Boolean));
  };
  draw();
  return h('div', { class: 'section' }, shead('in', 'جهّز حسابي في لينكدإن'), out);
}

let cvDraft = null; let cvOpen = false; let tryJob = { title: '', text: '' }; let tryOut = null; let tryBusy = false;
const WHY = { same: 'سيرتك مناسبة لهذي الوظيفة مثل ما هي، ما احتاجت تعديل.', type: 'ملف .doc القديم ما أقدر أعدّل داخله. احفظه PDF أو Word جديد (docx) وارفعه.', arabic: 'سيرتك بالعربي. ارفع نسخة إنجليزية عشان أعدّلها لكل وظيفة.', unreadable: 'الملف صورة أو ما ينقرأ نصه، فما أقدر أعدّل داخله. ارفعه PDF نصي أو Word.' };
function cvSection() {
  const P = S.profile; const tailor = P.cvMode === 'tailor'; const r = P.cvRead;
  const opt = (v, t, d) => h('label', { class: 'pick' + ((v === 'tailor') === tailor ? ' on' : '') }, h('input', { type: 'radio', name: 'cvmode', checked: (v === 'tailor') === tailor, onchange: async () => { if (await safe(() => window.api.cvMode(v), v === 'tailor' ? 'بأعدّلها لكل وظيفة' : 'بأرسلها مثل ما هي')) refresh(); } }), h('div', {}, h('b', {}, t), h('div', { class: 'small muted' }, d)));
  const up = async () => { const n = await safe(() => window.api.pickCv()); if (n) { cvDraft = null; tryOut = null; toast('انرفعت سيرتك'); refresh(); } };
  const out = tryOut ? h('div', { class: 'field' }, tryOut.changed ? h('div', {}, h('p', {}, h('b', {}, 'فتحت لك النسخة المعدّلة. هذا اللي تغيّر، والباقي مثل ما هو:')), changeList(tryOut.changes)) : h('p', { class: 'muted' }, WHY[tryOut.why] || 'ما قدرت أعدّل هالملف بدون ما يتأثر شكله، فبأرسله مثل ما هو.')) : null;
  return h('div', { class: 'section' }, shead('file', 'سيرتك'),
    h('div', { class: 'file' + (P.cvName ? ' has' : '') }, h('span', { class: 'fic' }, ic('file')), h('div', { class: 'grow' }, h('b', {}, P.cvName || 'ما رفعت سيرة للحين'), h('div', { class: 'small muted' }, !P.cvName ? 'PDF أو Word.' : P.cvMade ? 'صنعها البرنامج.' : r && r.experience.length ? `قريت منها ${r.experience.length === 1 ? 'خبرة وحدة' : r.experience.length === 2 ? 'خبرتين' : r.experience.length + ' خبرات'} و${r.skills.length} مهارة.` : 'ملفك الأصلي.')),
      P.cvName ? h('button', { class: 'btn sm', onclick: () => safe(() => window.api.previewCv()) }, 'افتحها') : null, h('button', { class: 'btn sm' + (P.cvName && !P.cvMade ? '' : ' primary'), onclick: up }, P.cvName ? 'ارفع غيرها' : 'ارفع سيرتي'),
      P.cvOrig ? h('button', { class: 'btn sm primary', onclick: async () => { if (await safe(() => window.api.restoreCv(), 'رجعت سيرتك الأصلية')) { cvDraft = null; refresh(); } } }, 'ارجع لسيرتي الأصلية') : null),
    h('div', { class: 'picks', role: 'radiogroup', 'aria-label': 'وش أرسل للشركات' },
      opt('original', 'أرسل سيرتي مثل ما هي', 'نفس ملفك بالضبط، بدون أي تغيير.'),
      opt('tailor', 'عدّلها على مقاس كل وظيفة', 'نفس الشكل والخط والأماكن. أقدّم الأهم للوظيفة، وأستخدم كلامك وأجوبتك بس، وكلها بالإنجليزي.')),
    tailor || tryOut ? h('div', {}, shead('spark', 'شف كيف تطلع قبل ما أرسلها'),
      field('مسمى الوظيفة', h('input', { type: 'text', value: tryJob.title, placeholder: 'Sales Representative', oninput: e => tryJob.title = e.target.value })),
      field('نص الإعلان', h('textarea', { value: tryJob.text, placeholder: 'الصق نص أي إعلان هنا', oninput: e => tryJob.text = e.target.value })),
      h('button', { class: 'btn', disabled: tryBusy, onclick: async () => { tryBusy = true; tryOut = null; render(); const x = await safe(() => window.api.tryCv(tryJob.title, tryJob.text)); tryBusy = false; tryOut = x; render(); } }, ic('play'), tryBusy ? 'أعدّلها…' : 'جرّب، بدون إرسال'), out,
      S.ai && Object.values(S.ai.has || {}).some(Boolean) ? null : h('p', { class: 'small muted' }, 'بدون مفتاح ذكاء: أرتّب النقاط والمهارات والعنوان على الوظيفة. مع مفتاح مجاني (الإعدادات): أحسّن الصياغة نفسها بعد.')) : null);
}

function viewCv() {
  const P = S.profile;
  if (!cvDraft) cvDraft = JSON.parse(JSON.stringify(P.cvData || P.cvRead || { name: P.nameEn || (/[a-z]/i.test(P.fullName) ? P.fullName : ''), title: P.titles.find(t => /[a-z]/i.test(t)) || '', phone: P.phone, email: P.email, city: (P.cities[0] || ''), linkedin: P.linkedinUrl, summary: P.about, experience: [], education: [], skills: [], certs: [], languages: [] }));
  const c = cvDraft;
  const inp = (k, ph, dir) => h('input', { type: 'text', value: c[k] || '', placeholder: ph || '', dir: dir || null, oninput: e => c[k] = e.target.value });
  const lines = (k, ph) => h('textarea', { value: (c[k] || []).join('\n'), placeholder: ph, oninput: e => c[k] = e.target.value.split('\n').map(x => x.trim()).filter(Boolean) });
  const expBox = h('div');
  const drawExp = () => expBox.replaceChildren(...c.experience.map((e, i) => h('div', { class: 'exp' },
    h('div', { class: 'row' }, field('المسمى', h('input', { type: 'text', value: e.role, oninput: ev => e.role = ev.target.value })), field('الشركة', h('input', { type: 'text', value: e.company, oninput: ev => e.company = ev.target.value }))),
    h('div', { class: 'row' }, field('من', h('input', { type: 'text', value: e.from, placeholder: '2022', oninput: ev => e.from = ev.target.value })), field('إلى', h('input', { type: 'text', value: e.to, placeholder: 'Present', oninput: ev => e.to = ev.target.value }))),
    field('الإنجازات (سطر لكل نقطة)', h('textarea', { value: (e.bullets || []).join('\n'), oninput: ev => e.bullets = ev.target.value.split('\n').map(x => x.trim()).filter(Boolean) })),
    h('button', { class: 'btn ghost sm', onclick: () => { c.experience.splice(i, 1); drawExp(); } }, ic('trash'), 'احذف الخبرة'))));
  drawExp();
  return [
    h('div', { class: 'bar' }, h('h1', {}, 'سيرتي و LinkedIn')),
    cvSection(),
    liProfileSection(),
    h('details', { class: 'section', open: cvOpen, ontoggle: e => { cvOpen = e.target.open; } }, h('summary', {}, h('b', {}, 'ما عندك سيرة؟ اصنع وحدة بالإنجليزي')),
      h('p', { class: 'small muted' }, 'سيرة مرتبة تقرأها أنظمة التوظيف (ATS). تطلع دايم بالإنجليزي. ملفك الأصلي ما ينحذف، وترجع له متى ما بغيت.'),
      field('الاسم بالإنجليزي', inp('name', 'Mohammed Abdullah Al Ahmad', 'ltr')),
      h('div', { class: 'row' }, field('المسمى', inp('title', 'Agricultural Engineer')), field('المدينة', inp('city'))),
      h('div', { class: 'row' }, field('الجوال', inp('phone', '', 'ltr')), field('الإيميل', inp('email', '', 'ltr'))),
      field('LinkedIn', inp('linkedin', 'https://www.linkedin.com/in/…', 'ltr')),
      field('الملخص', h('textarea', { value: c.summary || '', oninput: e => c.summary = e.target.value })),
      shead('brief', 'الخبرات'), expBox,
      h('button', { class: 'btn sm', onclick: () => { c.experience.push({ role: '', company: '', place: '', from: '', to: '', bullets: [] }); drawExp(); } }, '+ أضف خبرة'),
      field('التعليم (سطر لكل شهادة: الشهادة – الجامعة – السنة)', h('textarea', { value: (c.education || []).map(e => [e.degree, e.school, e.year].filter(Boolean).join(' – ')).join('\n'), oninput: e => c.education = e.target.value.split('\n').filter(x => x.trim()).map(l => { const [degree, school, year] = l.split(/\s+[–-]\s+/); return { degree: degree || '', school: school || '', year: year || '' }; }) })),
      field('المهارات (سطر لكل مهارة)', lines('skills')),
      field('الشهادات والدورات', lines('certs')),
      field('اللغات', lines('languages')),
      h('div', { class: 'acts' },
        h('button', { class: 'btn', onclick: async () => { const r = await safe(() => window.api.improveCv(c)); if (r) { cvDraft = r; render(); toast('حسّنتها، راجعها قبل ما تصنع'); } } }, ic('spark'), 'حسّنها بالذكاء'),
        h('button', { class: 'btn', onclick: () => safe(() => window.api.saveCv(c), 'انحفظت') }, 'احفظ'),
        h('button', { class: 'btn primary', onclick: async () => { const r = await safe(() => window.api.buildCv(c)); if (r) { cvDraft = null; toast('✅ صارت سيرتك: ' + r.name); refresh(); } } }, ic('file'), 'اصنع السيرة PDF')))
  ];
}

function viewSettings() {
  const p = S.profile, src = S.sources, sc = S.schedule;
  const saveAll = async () => { if (await safe(() => window.api.saveProfile(p)) && await safe(() => window.api.saveSources(src)) && await safe(() => window.api.saveSchedule(sc)) && await safe(() => window.api.saveLinkedIn(S.linkedin))) { toast('✅ انحفظت الإعدادات'); refresh(); } };
  const sec = (icon, title, ...kids) => h('div', { class: 'section' }, shead(icon, title), ...kids);
  return [
    h('div', { class: 'bar stick' }, h('h1', {}, 'الإعدادات'), h('button', { class: 'btn primary', onclick: saveAll }, ic('check'), 'احفظ التغييرات')),
    sec('user', 'معلوماتك', ...formProfile(p)),
    sec('search', 'الوظايف اللي أدوّرها', ...formTargets(p),
      h('div', { class: 'row' },
        field('أقصى عدد تقديمات في اليوم', h('input', { type: 'number', min: 1, max: 30, value: p.dailyLimit, oninput: e => p.dailyLimit = e.target.value })),
        field('أرسل متابعة بعد كم يوم؟', h('input', { type: 'number', min: 0, max: 60, value: p.followupDays, oninput: e => p.followupDays = e.target.value }), 'صفر = بدون متابعة'))),
    sec('file', 'السيرة والرسائل', ...formMessage(p),
      field('نص رسالة المتابعة', h('textarea', { value: p.followupTemplate, oninput: e => p.followupTemplate = e.target.value }), '{date} = تاريخ التقديم')),
    sec('mail', 'الإيميل', ...formMail(S.mail)),
    sec('globe', 'المواقع', ...formSources(src)),
    sec('clock', 'المواعيد', ...formSchedule(sc)),
    sec('user', 'معلومات للنماذج', ...formFacts(p)),
    sec('in', 'LinkedIn', ...formLinkedIn(S.linkedin)),
    sec('spark', 'الذكاء (اختياري)', ...formAi()),
    sec('sheet', 'ملف Excel',
      toggleRow('حدّث ملف Excel لحاله', 'بعد كل جولة أحفظ كل تقديماتك في ملف داخل مجلد «المستندات».', !!S.excel?.auto, v => { S.excel.auto = v; safe(() => window.api.saveExcel(v)); }),
      h('button', { class: 'btn', onclick: () => safe(() => window.api.openExcel()) }, ic('sheet'), 'افتح الملف')),
    h('div', { class: 'section danger' }, shead('lock', 'الخصوصية'),
      box(S.encrypted ? 'shield' : 'alert', S.encrypted ? '' : 'warn', S.encrypted ? 'بياناتك مشفّرة بنظام التشغيل في جهازك.' : 'نظامك ما يدعم التشفير، فبياناتك محفوظة في جهازك بدون تشفير.'),
      S.passMemoryOnly ? box('alert', 'warn', 'لأن التشفير غير متاح، كلمة مرور الإيميل ما تنحفظ. بتحتاج تدخلها من جديد كل ما تفتح البرنامج.') : null,
      h('button', { class: 'btn danger', onclick: async () => { if (await safe(() => window.api.wipeData())) { step = 0; refresh(); } } }, ic('trash'), 'احذف كل بياناتي من الجهاز'),
      h('button', { class: 'btn ghost', onclick: () => window.api.quitApp() }, ic('stop'), 'سكّر البرنامج نهائياً'))
  ];
}

function dashboard() {
  const needs = Object.values(S.jobs).filter(j => j.status === 'needs_action').length;
  const T = (k, icon, t, extra) => h('button', { class: 'tab' + (tab === k ? ' on' : ''), 'aria-current': tab === k ? 'page' : null, onclick: async () => { if (tab === 'me' && k !== 'me') { iv = null; tab = k; cvDraft = null; return refresh(); } tab = k; render(); } }, ic(icon), h('span', { class: 'lbl' }, t), extra);
  const newReplies = (S.replies || []).filter(r => !r.handled).length;
  const view = tab === 'jobs' ? viewJobs() : tab === 'settings' ? viewSettings() : tab === 'replies' ? viewReplies() : tab === 'cv' ? viewCv() : tab === 'me' ? viewMe() : viewHome();
  return h('div', { class: 'shell' },
    h('nav', { class: 'side', 'aria-label': 'القائمة' }, logo(),
      T('home', 'home', 'الرئيسية'), T('jobs', 'list', 'الوظايف', needs ? h('span', { class: 'count', 'aria-label': needs + ' تحتاجك' }, needs) : null), T('replies', 'chat', 'الردود', newReplies ? h('span', { class: 'count' }, newReplies) : null), T('me', 'user', 'خلني أعرفك'), T('cv', 'file', 'سيرتي و LinkedIn'), T('settings', 'sliders', 'الإعدادات'),
      h('div', { class: 'foot' }, ic('heart'), 'مجاني ومفتوح المصدر · ' + (S.appVersion || ''))),
    h('main', { class: 'main' }, ...view));
}

function render() {
  if (!S) return;
  const y = document.querySelector('.main')?.scrollTop || 0;
  $app.replaceChildren(S.onboarded ? dashboard() : onboarding());
  const m = document.querySelector('.main'); if (m) m.scrollTop = y;
}

window.api.onProgress((ev) => {
  if (ev.type === 'liprof') { liProfLog.push(ev.text); if (tab === 'cv') toast(ev.text); return; }
  // Only take the Chrome status: a full refresh would throw away what the user is typing.
  if (ev.type === 'chrome') { window.api.getState().then(n => { S.chromeStatus = n.chromeStatus; S.linkedinSignedIn = n.linkedinSignedIn; render(); }); return; }
  if (ev.type === 'update') { if (S) { S.update = ev.update; if (tab === 'home' && S.onboarded) render(); } return; }
  if (ev.type === 'step') { progress.on = true; progress.text = ev.text; }
  if (ev.type === 'log') { progress.logs.push(ev.text); }
  if (ev.type === 'done') { progress = { on: false, text: '', logs: [] }; toast(ev.summary.offline ? 'ما فيه إنترنت، جرّب بعدين' : ev.summary.stopped ? `وقفت. قدّمت على ${ev.summary.applied}` : `خلصت الجولة: قدّمت على ${ev.summary.applied}`); refresh(); return; }
  if (tab === 'home') render();
});

refresh();
