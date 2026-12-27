'use strict';
const assert = require('assert');
const f = require('../src/main/filters');

const profile = { titles: ['مهندس زراعي', 'landscape engineer'], exclude: ['مشرف', 'supervisor'], cities: ['الرياض', 'riyadh'], maxYears: 5, minSalary: 9000 };

assert.strictEqual(f.requiredYears('خبرة لا تقل عن 8 سنوات'), 8);
assert.strictEqual(f.requiredYears('3-5 years of experience'), 3);
assert.strictEqual(f.requiredYears('خبرة ٤ سنوات'), 4);
assert.strictEqual(f.requiredYears('حديث التخرج'), 0);
assert.strictEqual(f.requiredYears('بدون ذكر'), null);
assert.strictEqual(f.maxSalary('الراتب 2500 ريال'), 2500);
assert.strictEqual(f.maxSalary('Salary SAR 8,000 – 12,000'), 12000);
assert.strictEqual(f.maxSalary('رقم 0501234567'), null);

assert.deepStrictEqual(f.evaluate({ title: 'مطلوب مهندس زراعى', city: 'الرياض', text: 'خبرة 3 سنوات' }, profile).ok, true);
assert.strictEqual(f.evaluate({ title: 'مشرف زراعي', city: 'الرياض', text: '' }, profile).ok, false);
assert.strictEqual(f.evaluate({ title: 'مهندس زراعي', city: 'جدة', text: '' }, profile).ok, false);
assert.strictEqual(f.evaluate({ title: 'مهندس زراعي', city: 'الرياض', text: 'خبرة 8 سنوات' }, profile).ok, false);
assert.strictEqual(f.evaluate({ title: 'Landscape Engineer', city: 'Riyadh', text: 'salary 2500 SAR' }, profile).ok, false);
assert.strictEqual(f.evaluate({ title: 'Landscape Engineer', city: '', text: 'Cairo, Egypt' }, profile).ok, false);
assert.deepStrictEqual(f.extractEmails('ارسل على HR@Company.com. أو jobs@x.sa'), ['hr@company.com', 'jobs@x.sa']);
assert.strictEqual(f.evaluate({ title: 'Landscape Engineer', city: '', text: 'Example Developments is Hiring' }, profile).cityUnknown, true);
assert.strictEqual(f.looksSaudi({ title: 'Landscape Engineer', text: 'Example Developments is Hiring' }, 'hr@example-eg.com'), false);
assert.strictEqual(f.looksSaudi({ title: 'مهندس زراعي', text: '' }, 'hr@company.com.sa'), true);
assert.strictEqual(f.looksSaudi({ title: 'مهندس زراعي', text: 'للعمل في المملكة' }, 'x@gmail.com'), true);
assert.strictEqual(f.looksSaudi({ title: 'مهندس زراعي', text: 'فرصة في المملكة المتحدة' }, 'x@gmail.com'), false);
assert.strictEqual(f.evaluate({ title: 'مهندس زراعي', city: 'الرياض', text: 'رقم الإعلان 734521 الراتب 7,500 الى 8,000 ريال', salaryMax: 8000 }, profile).ok, false);
assert.strictEqual(f.evaluate({ title: 'مهندس زراعي', city: 'الرياض', text: 'رقم الإعلان 2027 ريال', salaryMax: null }, profile).ok, true);
console.log('filters: all tests passed');
