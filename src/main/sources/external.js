'use strict';
// Applying on a company's own career page (reached from a LinkedIn "Apply"
// button or any ad link). Fills common ATS forms (Greenhouse, Lever, Workable,
// SmartRecruiters, Recruitee, Breezy, Teamtailor, Zoho, BambooHR, custom forms).
// Sites that need an account (Workday, Taleo, SuccessFactors, Oracle...) are
// handed to the user: the app never creates accounts or types passwords.

const B = require('../browser');
const F = require('../formfill');

const ACCOUNT_ATS = /(myworkdayjobs|workday|taleo|successfactors|oraclecloud|icims|jobvite\.com\/.*\/login|brassring|kenexa|sap\.com|ultipro|ukg|paylocity|adp\.com|bayt\.com|naukrigulf)/i;

function pageState() {
  const clean = (s) => String(s || '').replace(/[\u200e\u200f\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const vis = (e) => !!(e.offsetParent || e.getClientRects().length);
  const t = clean(document.body?.innerText || '').slice(0, 6000);
  const pw = [...document.querySelectorAll('input[type=password]')].some(vis);
  const inputs = [...document.querySelectorAll('input:not([type=hidden]):not([type=search]), textarea, select')].filter(vis).length;
  const file = !!document.querySelector('input[type=file]');
  const done = /(thank you for (applying|your application)|application (has been )?(received|submitted)|we('ve| have) received your application|تم استلام طلبك|تم إرسال طلبك|شكرا(ً)? لتقديمك|تم التقديم بنجاح)/i.test(t);
  const account = /(create (your |an )?account|register \/ log ?in|sign up to apply|sign in to apply|log ?in to apply|already have an account|إنشاء حساب|انشاء حساب|سجّل دخولك للتقديم|تسجيل الدخول للتقديم)/i.test(t);
  const form = !!document.querySelector('input[type=file], input[type=email], input[autocomplete=email], input[name*="email" i], input[name*="first" i], input[id*="first" i], input[name*="phone" i]');
  const captcha = !!document.querySelector('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], .g-recaptcha, .h-captcha');
  const btns = [...document.querySelectorAll('button, a, input[type=submit]')].filter(vis).map(b => clean(b.innerText || b.value || b.getAttribute('aria-label')));
  return { pw, account, form, inputs, file, done, captcha, btns: btns.slice(0, 40), title: document.title };
}
function markByText(re) {
  document.querySelectorAll('[data-musaed-btn]').forEach(e => e.removeAttribute('data-musaed-btn'));
  const rx = new RegExp(re, 'i');
  const vis = (e) => !!(e.offsetParent || e.getClientRects().length);
  const b = [...document.querySelectorAll('button, a, input[type=submit]')].filter(vis).find(b => rx.test(String(b.innerText || b.value || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim()));
  if (!b) return ''; b.setAttribute('data-musaed-btn', '1'); return '[data-musaed-btn="1"]';
}
function markFileInput() {
  const fs = [...document.querySelectorAll('input[type=file]')];
  if (!fs.length) return '';
  const lab = (e) => ((e.labels?.[0]?.innerText || '') + ' ' + (e.name || '') + ' ' + (e.id || '') + ' ' + (e.getAttribute('aria-label') || '') + ' ' + (e.closest('div,section,fieldset')?.innerText || '').slice(0, 200)).toLowerCase();
  const f = fs.find(e => /(resume|cv|السيره|السيرة)/.test(lab(e))) || fs[0];
  f.setAttribute('data-musaed-file', '1');
  return '[data-musaed-file="1"]';
}

const APPLY_BTN = '^(apply|apply now|apply for this job|apply for this position|submit your application|قدّم الآن|قدم الآن|تقدم الآن|التقديم|تقديم|قدّم)$';
const SUBMIT_BTN = '^(submit|submit application|send application|apply|send|finish|complete application|إرسال|ارسال|إرسال الطلب|تقديم|إنهاء|قدّم الطلب)$';
const NEXT_BTN = '^(next|continue|save and continue|التالي|متابعة|استمرار)$';

async function tap(d, re) { const sel = await d.run('markByText', re); if (!sel) return ''; await d.click(sel); return sel; }

async function applyHere(d, job, ctx) {
  const url = (await d.url());
  if (ACCOUNT_ATS.test(url)) return { status: 'needs_action', action: 'login', reason: 'موقع الشركة يحتاج حساب وتسجيل دخول. افتحه وسجّل، وقدّم من هناك' };
  let st = await d.run('pageState');
  if (st.done) return { status: 'applied', method: 'موقع الشركة', reason: 'مقدّم عليها' };
  if (!st.form && !st.pw && !st.account) { await tap(d, APPLY_BTN); await B.sleep(4500); st = await d.run('pageState'); }
  for (let step = 0; step < 5; step++) {
    if (st.done) return { status: 'applied', method: 'موقع الشركة' };
    if (st.pw || st.account) return { status: 'needs_action', action: 'login', reason: 'موقع الشركة يطلب تسجيل دخول أو إنشاء حساب. افتحه وسجّل بنفسك، وقدّم من هناك' };
    if (!st.form) return { status: 'needs_action', action: 'open', reason: 'ما لقيت نموذج التقديم في موقع الشركة' };
    if (st.file && !ctx.uploaded && ctx.cvPath) { const sel = await d.run('markFileInput'); if (sel) { ctx.uploaded = !!(await d.setFile(sel, ctx.cvFor ? await ctx.cvFor(job) : ctx.cvPath)); await B.sleep(2500); } }
    const { fields } = await F.scan(d, '');
    const { answers, missing } = await F.resolve(fields, ctx.profile, ctx.aiKeys, job, ctx.note);
    if (answers.length) { await F.fill(d, answers); await B.sleep(1200); }
    if (missing.length) return { status: 'needs_action', action: 'open', reason: 'موقع الشركة يسأل: ' + missing.slice(0, 3).join(' · ') };
    if (st.captcha) return { status: 'needs_action', action: 'open', reason: 'موقع الشركة فيه تحقق «لست روبوت». عبّيت لك البيانات، كمّل بنفسك' };
    if (ctx.dryRun) return { status: 'dry', reason: 'جاهز للإرسال في موقع الشركة (تجربة)' };
    await B.sleep(1500 + Math.random() * 3000);
    const clicked = (await tap(d, SUBMIT_BTN)) || (await tap(d, NEXT_BTN));
    if (!clicked) return { status: 'needs_action', action: 'open', reason: 'ما لقيت زر الإرسال في موقع الشركة' };
    await B.sleep(4500);
    st = await d.run('pageState');
  }
  return st.done ? { status: 'applied', method: 'موقع الشركة' } : { status: 'needs_action', action: 'open', reason: 'ما تأكدت إن الطلب انرسل. افتح الرابط وتأكد' };
}

module.exports = { applyHere, ACCOUNT_ATS };

module.exports.PAGE = { pageState, markByText, markFileInput };
