'use strict';
// Generic form reading/filling inside a site window (LinkedIn Easy Apply dialog
// and company career pages). Page code is self-contained and returns plain JSON.

const B = require('./browser');
const A = require('./answers');
const ai = require('./ai');

// Reads every visible, editable field inside `scope` (CSS selector) and tags it.
function scanInPage(scope) {
  const root = scope ? document.querySelector(scope) : document;
  if (!root) return { fields: [], hasFile: false };
  const vis = (e) => !!(e.offsetParent || e.getClientRects().length) && !e.disabled;
  const clean = (s) => String(s || '').replace(/[\u200e\u200f\u2066-\u2069*✱]/g, '').replace(/\s+/g, ' ').trim();
  const labelOf = (e) => {
    if (e.getAttribute('aria-label')) return clean(e.getAttribute('aria-label'));
    if (e.labels && e.labels[0]) return clean(e.labels[0].innerText);
    const lb = e.getAttribute('aria-labelledby');
    if (lb) return clean(lb.split(' ').map(id => document.getElementById(id)?.innerText || '').join(' '));
    const fs = e.closest('fieldset'); if (fs && fs.querySelector('legend')) return clean(fs.querySelector('legend').innerText);
    let c = e.parentElement; for (let k = 0; k < 4 && c; k++) { const t = clean(c.innerText); if (t && t.length < 200) return t; c = c.parentElement; }
    return clean(e.name || e.placeholder || '');
  };
  let n = 0; const fields = []; const groups = {};
  for (const e of root.querySelectorAll('input, select, textarea')) {
    if (!vis(e) && e.type !== 'radio' && e.type !== 'checkbox') continue;
    const type = (e.tagName === 'SELECT') ? 'select' : (e.tagName === 'TEXTAREA') ? 'textarea' : (e.type || 'text').toLowerCase();
    if (['hidden', 'submit', 'button', 'search', 'password', 'image', 'reset'].includes(type)) continue;
    if (type === 'file') continue;
    const req = e.required || e.getAttribute('aria-required') === 'true' || /\*/.test(e.labels?.[0]?.innerText || '');
    if (type === 'radio') {
      const g = e.name || ('r' + n);
      let opt = clean(e.labels?.[0]?.innerText || '');
      if (!opt) { let c = e.parentElement; for (let k = 0; k < 3 && c && !opt; k++) { const t = clean(c.innerText); if (t && t.length < 60 && c.querySelectorAll('input[type=radio]').length === 1) opt = t; c = c.parentElement; } }
      if (!opt) opt = clean(e.nextElementSibling?.innerText || e.value);
      const key = 'mf' + (n++); e.setAttribute('data-musaed', key);
      if (!groups[g]) { groups[g] = { key: 'g:' + g, label: labelOf(e), kind: 'radio', options: [], optKeys: [], required: req, value: '' }; fields.push(groups[g]); }
      groups[g].options.push(opt); groups[g].optKeys.push(key);
      if (e.checked) groups[g].value = opt;
      continue;
    }
    const key = 'mf' + (n++); e.setAttribute('data-musaed', key);
    const f = { key, label: labelOf(e), kind: type === 'number' || e.inputMode === 'numeric' ? 'number' : type, required: req, value: type === 'checkbox' ? (e.checked ? 'on' : '') : clean(e.value) };
    if (type === 'select') { f.options = [...e.options].map(o => clean(o.text)).filter(t => t && !/^(select|اختر|تحديد خيار|choose)/i.test(t)); f.kind = 'select'; if (e.selectedIndex <= 0) f.value = ''; }
    fields.push(f);
  }
  const hasFile = !!root.querySelector('input[type=file]');
  return { fields, hasFile };
}

// Native <select> boxes are set directly (no typing involved).
function setSelect(key, value) {
  const e = document.querySelector(`[data-musaed="${key}"]`); if (!e || e.tagName !== 'SELECT') return false;
  const o = [...e.options].find(o => o.text.replace(/\s+/g, ' ').trim() === value) || [...e.options].find(o => o.text.includes(value));
  if (!o) return false;
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, o.value);
  e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}
function fieldState(key) { const e = document.querySelector(`[data-musaed="${key}"]`); if (!e) return null; return { tag: e.tagName, type: e.type || '', checked: !!e.checked }; }

async function scan(d, scope) { return d.run('scanInPage', scope || ''); }
// Fills like a person: real clicks on choices, real typing in text boxes,
// short pauses between fields.
async function fill(d, answers) {
  let done = 0;
  for (const a of answers) {
    const pause = () => new Promise(r => setTimeout(r, 500 + Math.random() * 1500));
    if (a.optKey) { if (await d.click(`[data-musaed="${a.optKey}"]`)) done++; await pause(); continue; }
    const st = await d.run('fieldState', a.key); if (!st) continue;
    if (st.type === 'checkbox') { if (!st.checked && a.value) { await d.click(`[data-musaed="${a.key}"]`); done++; } await pause(); continue; }
    if (st.tag === 'SELECT') { if (await d.run('setSelect', a.key, a.value)) done++; await pause(); continue; }
    if (await d.type(`[data-musaed="${a.key}"]`, String(a.value))) done++;
    await pause();
  }
  return done;
}

// An answer the user already gave in the app to the same question.
const qkey = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 160);
function saved(qa, f, isOpt) {
  const k = qkey(f.label); const x = k.length > 3 && qa && Object.prototype.hasOwnProperty.call(qa, k) ? qa[k] : null; if (!x || !x.a) return null;
  if (!isOpt) return f.kind === 'number' ? ((x.a.match(/\d+/) || [])[0] ?? null) : x.a;
  const n = (s) => qkey(s); const yes = /^(نعم|yes)$/i.test(x.a.trim()), no = /^(لا|no)$/i.test(x.a.trim());
  return f.options.find(o => n(o) === n(x.a)) || (yes ? f.options.find(o => /^(yes|نعم)$/i.test(o.trim())) : no ? f.options.find(o => /^(no|لا)$/i.test(o.trim())) : null) || f.options.find(o => n(x.a).length > 1 && n(o).includes(n(x.a))) || null;
}

// Decide answers for the fields that are empty. Returns { answers, missing[] }.
async function resolve(fields, profile, aiKeys, job, coverNote) {
  const answers = []; const missing = [];
  for (const f of fields) {
    if (f.value) continue;
    if (f.kind === 'radio') f.required = true;   // LinkedIn & most ATS require every radio question
    const isOpt = f.kind === 'radio' || f.kind === 'select';
    let v = null;
    if (f.kind === 'checkbox') { if (/(agree|consent|terms|privacy|acknowledge|confirm|اوافق|أوافق|الشروط|الخصوصية|أقر)/i.test(f.label) || /^(english|arabic)\b|العربي|الإنجليزي|الانجليزي/i.test(f.label)) v = 'on'; else continue; }
    else v = saved(profile.qa, f, isOpt) ?? A.answer(f.label, isOpt ? f.options : [], f.kind, profile);
    if (v == null && f.kind === 'textarea' && /(cover|message|رساله|رسالة|why|لماذا|about you)/i.test(f.label)) v = coverNote || null;
    if (v == null && ai.enabled(aiKeys)) v = await ai.answerQuestion(aiKeys, profile, f.label, isOpt ? f.options : [], f.kind === 'number' ? 'number' : 'text');
    if (v == null && !f.required) continue;
    if (v == null) { missing.push(f.label || 'سؤال'); if (profile.onAsk) profile.onAsk({ q: f.label, options: isOpt ? f.options.slice(0, 12) : [] }); continue; }
    if (f.kind === 'radio') { const i = f.options.indexOf(v); if (i < 0) { missing.push(f.label); continue; } answers.push({ key: f.key, optKey: f.optKeys[i] }); }
    else answers.push({ key: f.key, value: v });
  }
  return { answers, missing };
}

module.exports = { scan, fill, resolve, qkey };

module.exports.PAGE = { scanInPage, setSelect, fieldState };
