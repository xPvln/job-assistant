'use strict';
// Fitting the user's own CV to a job: same look, same facts, English only.
const assert = require('assert'); const fs = require('fs'); const path = require('path');
const T = require('../src/main/tailor'); const cvText = require('../src/main/cvtext'); const cv = require('../src/main/cv'); const E = require('../src/main/cvenglish'); const I = require('../src/main/interview'); const L = require('../src/main/letter'); const F = require('../src/main/formfill');
const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n)); const N = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const job = { title: 'Customer Service Representative', text: 'Customer service representative in Riyadh. Handle complaints and inquiries, process orders, CRM, communication skills, records and reports, SAP knowledge, Power BI dashboards.' };
const p = { titles: ['Customer Service Representative', 'خدمة عملاء'], facts: { skills: ['CRM'], cannot: ['SAP'] }, story: '' };
(async () => {
  // reading: the file keeps its text out of order, the app must still read it like a person
  const t = await cvText.read(fx('classic.pdf'), '.pdf'); const c = cv.fromText(t);
  assert.strictEqual(c.name, 'SAMI KHALID AL HARTHI'); assert.strictEqual(c.experience.length, 4); assert.deepStrictEqual(c.experience.map(e => [e.from, e.to]), [['Aug 2026', 'Present'], ['Jul 2025', 'Jul 2025'], ['Aug 2024', 'Nov 2024'], ['May 2023', 'Nov 2023']]);
  assert.ok(/966 55 123 4567/.test(c.phone) && c.summary.startsWith('Business Management graduate') && c.skills.length === 12 && c.languages.length === 2 && c.certs.length === 2);
  assert.ok(!c.experience.some(e => /[\u0600-\u06ff]/.test(JSON.stringify(e))));

  for (const f of ['classic.pdf', 'flow.pdf', 'flow.docx']) {
    const ext = path.extname(f); const r = await T.make(fx(f), ext, job, p, { rewrite: async ({ items }) => items.map(i => ({ id: i.id, text: 'Expert in SAP with 15 years, مبيعات' })) });
    assert.ok(r.ok && r.changed, f + ' ' + r.why); const a = await T.loadFile(fx(f), ext), b = await T.loadFile(r.buf, ext); const ta = a.blocks.map(x => x.text), tb = b.blocks.map(x => x.text);
    assert.strictEqual(ta.length, tb.length, f); assert.ok(!/[\u0600-\u06ff]|SAP|Expert/.test(tb.join('\n')));
    if (ext === '.pdf') a.blocks.forEach((x, i) => { const y = b.blocks[i]; assert.ok(Math.abs(x.y - y.y) < 0.6 && Math.abs(x.size - y.size) < 0.05 && x.lines.length === y.lines.length && (x.centered || Math.abs(x.x - y.x) < 0.8), f + ': moved: ' + x.text); });
    for (const x of ta) if (/\d{4}|@/.test(x)) assert.ok(tb.map(N).join('|').includes(N(x)), 'lost ' + x);       // jobs, dates, contacts
    for (const ch of r.changes.filter(z => z.kind === 'bullet')) assert.ok(ta.includes(ch.to));                    // invented wording was refused
  }
  const m = await T.make(fx('classic.pdf'), '.pdf', job, p); assert.ok(m.changes.some(x => x.kind === 'title' && x.to.startsWith('Customer Service Representative |')) && m.changes.some(x => x.kind === 'skill' && x.to === 'CRM'));
  // honest wording check
  const tr = T.truth('Prepared reports for 3 sites using Excel. Assisted customers.', p); const o = 'Prepared reports for 3 sites using Excel.';
  assert.ok(T.honest('Prepared daily reports for 3 sites using Excel.', o, tr, 'bullet')); for (const bad of ['Prepared reports for 5 sites using Excel.', 'Prepared reports using Excel.', 'Prepared reports for 3 sites using Tableau.', 'Prepared Power BI reports for 3 sites using Excel.', 'أعددت reports for 3 sites using Excel.']) assert.ok(!T.honest(bad, o, tr, 'bullet'), bad);
  assert.strictEqual((await T.make(Buffer.from('%PDF-1.4 broken'), '.pdf', job, p).catch(() => ({ ok: false }))).ok, false);
  // questions about what ads want
  assert.deepStrictEqual(T.gaps(job, p, t), ['Power BI']); assert.deepStrictEqual(T.gaps({ title: 'x', text: 'مطلوب مهندس زراعي بخبرة في أنظمة الري ومكافحة الآفات وإتقان الأوتوكاد وبريمافيرا، والعمل ضمن فريق، ورخصة قيادة سارية المفعول، والدوام في مدينة الرياض براتب مجزي وبدلات.' }, { facts: {} }, 'AutoCAD'), ['Primavera P6', 'Irrigation Systems', 'Pest Control', 'Driving License']);
  // the CV maker: the user's CV stays the base, Arabic answers never leak in
  const a = { hasExp: 'نعم', employed: 'نعم', 'job0.company': 'Najd Trading Co.', 'job0.role': 'Sales Representative', 'job0.duties': 'بعت لمستشفى', 'job0.lead': 'نعم', 'job0.team': '1 متدرب', degree: 'بكالوريوس', major: "Bachelor's Degree in Business Administration", skills: 'CRM، إدخال البيانات' };
  const made = I.toCv(a, { fullName: 'سامي الحارثي', phone: '061234567', cities: ['الرياض'] }, c); assert.ok(!E.hasArabic(made)); assert.strictEqual(made.experience.length, 4); assert.strictEqual(made.name, c.name); assert.strictEqual(made.phone, c.phone); assert.ok(made.skills.includes('Data Entry') && made.education[0].degree === "Bachelor's Degree in Business Administration");
  const none = I.toCv(a, { fullName: 'سامي', nameEn: 'Sami Al Harthi', phone: '0551234567', cities: ['الرياض'] }, null); assert.strictEqual(none.city, 'Riyadh'); assert.deepStrictEqual(E.where(none), ['الخبرات']); assert.strictEqual(E.word('بكالوريوس إدارة أعمال'), "Bachelor's Degree in Business Administration"); assert.strictEqual(E.word('نوفمبر 2022'), 'Nov 2022');
  // letters
  assert.strictEqual(L.phoneOf({ phone: '061234567', cvRead: { phone: '+966 55 123 4567' } }), '+966 55 123 4567'); assert.strictEqual(L.askedSubject('subject line: "Site Engineer - Riyadh"'), 'Site Engineer - Riyadh');
  // answers given once are used in forms
  const q = 'Do you have a valid Iqama?'; const s = await F.resolve([{ key: '1', label: 'Can you use a forklift?', kind: 'radio', options: ['Yes', 'No'], optKeys: ['a', 'b'], value: '' }, { key: '2', label: 'Notice in weeks for the team', kind: 'number', required: true, value: '' }], { qa: { 'can you use a forklift': { a: 'لا' }, 'notice in weeks for the team': { a: '3 أسابيع' } } }, {}, {}, null);
  assert.deepStrictEqual(s.answers, [{ key: '1', optKey: 'b' }, { key: '2', value: '3' }]); assert.ok(q);
  console.log('tailor: all tests passed');
})().catch(e => { console.error(e); process.exit(1); });
