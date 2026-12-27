'use strict';
const assert = require('assert');
const I = require('../src/main/interview'); const { answer } = require('../src/main/answers'); const F = require('../src/main/filters');
const p = { titles: ['مهندس زراعي'], cities: ['الرياض'], fullName: 'أحمد' };
function run(cv, map) {
  const iv = { a: {}, extra: [] }; const asked = [];
  for (let i = 0; i < 80; i++) {
    const { next } = I.view(iv, p, cv); if (!next) return { iv, asked };
    asked.push(next.id); const v = next.id in map ? map[next.id] : next.optional ? '' : (next.value || (next.options || [])[1] || 'x1');
    iv.a[next.id] = I.check(iv, p, cv, next.id, v);
  }
  throw new Error('interview never ends');
}
// experienced and employed, two jobs taken from the CV
const cv = { experience: [{ role: 'مهندس زراعي', company: 'شركة الواحة', from: '2024', to: 'Present', bullets: ['ري'] }, { role: 'مهندس موقع', company: 'النور', from: '2020', to: '2023', bullets: ['زراعة'] }], skills: ['AutoCAD'], certs: [] };
const A = { hasExp: 'نعم', employed: 'نعم', 'job1.more': 'نعم', 'job2.more': 'لا', 'job0.lead': 'نعم', 'job0.team': '20 عامل', years: '٥', degree: 'بكالوريوس', major: 'زراعة', school: 'KSU', gpa: '4.00 من 5', sce: 'نعم', cannot: 'hardscape، IPM', english: 'جيد جداً', nationality: 'سعودي', notice: 'فوراً', relocate: 'لا', salaryRule: 'لا تكتب رقم', block: 'شركة ألف' };
const r = run(cv, A); const a = r.iv.a;
assert.ok(r.asked.includes('job1.duties') && !r.asked.includes('job0.left') && r.asked.includes('job1.left') && !r.asked.includes('salary') && !r.asked.includes('training'));
assert.strictEqual(a['job0.company'], 'شركة الواحة'); assert.strictEqual(a.years, '5');
const o = I.toProfile(a); assert.deepStrictEqual(o.blocked, ['شركة ألف', 'شركة الواحة']); assert.strictEqual(o.noticeDays, 0);
const text = I.toText(a); assert.ok(text.includes('Current job: مهندس زراعي at شركة الواحة') && text.includes('NO experience in: hardscape'));
const made = I.toCv(a, p, null); assert.strictEqual(made.experience.length, 2); assert.strictEqual(made.experience[0].to, 'Present');
// no experience: short path; and salary number path
const f = run(null, { hasExp: 'لا', salaryRule: 'اكتب رقم', salary: '9,000', years: 'x' });
assert.ok(f.asked.includes('training') && !f.asked.some(x => x.startsWith('job'))); assert.strictEqual(I.toProfile(f.iv.a).expectedSalary, '9000'); assert.strictEqual(I.toProfile(f.iv.a).yearsExp, 0);
assert.throws(() => I.check({ a: {} }, p, null, 'hasExp', 'ممكن')); assert.throws(() => I.check({ a: {} }, p, null, 'hasExp', '')); assert.throws(() => I.check({ a: {} }, p, null, '__proto__', 'x'));
// answers in forms
const P = { ...p, ...o, nationality: 'سعودي' }; const YN = ['Yes', 'No'];
assert.strictEqual(answer('Current job title', [], 'text', P), 'مهندس زراعي');
assert.strictEqual(answer('What is your current company?', [], 'text', P), 'شركة الواحة');
assert.strictEqual(answer('Are you currently employed?', YN, 'radio', P), 'Yes');
assert.strictEqual(answer('Do you have hardscape experience?', YN, 'radio', P), 'No');
assert.strictEqual(answer('How many years of experience do you have in IPM?', [], 'number', P), '0');
assert.strictEqual(answer('Do you have experience with AutoCAD?', YN, 'radio', { ...P, facts: { ...P.facts, skills: ['AutoCAD'] } }), 'Yes');
assert.strictEqual(answer('Current salary', [], 'number', P), null);
assert.strictEqual(answer('Are you willing to relocate?', YN, 'radio', P), 'No');
assert.strictEqual(answer('GPA', [], 'text', P), '4.00 من 5');
// blocked companies
const prof = { titles: ['مهندس زراعي'], exclude: [], cities: ['الرياض'], maxYears: 9, minSalary: 0, blocked: o.blocked };
assert.strictEqual(F.evaluate({ title: 'مهندس زراعي', company: 'الواحة', city: 'الرياض' }, prof).ok, false);
assert.strictEqual(F.evaluate({ title: 'مهندس زراعي', company: 'النور', city: 'الرياض' }, prof).ok, true);
console.log('interview: all tests passed');
