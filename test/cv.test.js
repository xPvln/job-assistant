'use strict';
const assert = require('assert');
const { buildHtml, fromText } = require('../src/main/cv');

const cv = { name: 'Ahmed <script>alert(1)</script>', title: 'Landscape Engineer', email: 'a@b.com', phone: '0500000000', city: 'Riyadh',
  summary: 'x" onload="y', experience: [{ role: 'Engineer', company: 'Acme & Co', from: '2020', to: '', bullets: ['<img src=x onerror=1>'] }],
  education: [{ degree: 'BSc', school: 'KSU', year: '2019' }], skills: ['AutoCAD', 'GIS'], certs: ['PMP'], languages: ['Arabic', 'English'] };
const html = buildHtml(cv);
assert.ok(html.includes('Ahmed &lt;script&gt;alert(1)&lt;/script&gt;'));
assert.ok(!/<script/i.test(html));
assert.ok(!/<img/i.test(html));
assert.ok(html.includes('Acme &amp; Co'));
assert.ok(html.includes('x&quot; onload=&quot;y'));
assert.ok(html.includes("default-src 'none'"));
assert.ok(!/https?:\/\//.test(html));
assert.ok(html.includes('dir="ltr"') && html.includes('Present'));
const ar = buildHtml({ ...cv, name: 'أحمد', lang: 'ar' });
assert.ok(ar.includes('dir="rtl"') && ar.includes('lang="ar"') && ar.includes('أحمد') && ar.includes('الخبرات العملية'));
assert.ok(buildHtml({}).includes('<h1></h1>'));

const p = fromText(`Ahmed Ali
Landscape Engineer
ahmed@example.com | 0551234567 | linkedin.com/in/ahmed
Summary
Engineer with 5 years.
Experience
Site Engineer - Acme Co - Riyadh 2019 - Present
• Managed irrigation
• Led team of 5
Education
BSc Agriculture - King Saud University 2018
Skills
AutoCAD, GIS, Irrigation
Languages
Arabic, English`);
assert.strictEqual(p.name, 'Ahmed Ali');
assert.strictEqual(p.title, 'Landscape Engineer');
assert.strictEqual(p.email, 'ahmed@example.com');
assert.ok(p.linkedin.includes('linkedin.com/in/ahmed'));
assert.strictEqual(p.summary, 'Engineer with 5 years.');
assert.strictEqual(p.experience.length, 1);
assert.strictEqual(p.experience[0].role, 'Site Engineer');
assert.strictEqual(p.experience[0].company, 'Acme Co');
assert.strictEqual(p.experience[0].from, '2019');
assert.deepStrictEqual(p.experience[0].bullets, ['Managed irrigation', 'Led team of 5']);
assert.strictEqual(p.education[0].year, '2018');
assert.deepStrictEqual(p.skills, ['AutoCAD', 'GIS', 'Irrigation']);
const pa = fromText('محمد سالم\nمهندس زراعي\nالمهارات\nري، تنسيق حدائق\nالتعليم\nبكالوريوس زراعة - جامعة الملك سعود 2015');
assert.strictEqual(pa.lang, 'ar'); assert.strictEqual(pa.name, 'محمد سالم');
assert.deepStrictEqual(pa.skills, ['ري', 'تنسيق حدائق']);
assert.strictEqual(pa.education[0].school, 'جامعة الملك سعود');
console.log('cv: all tests passed');
