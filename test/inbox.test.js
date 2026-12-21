'use strict';
const assert = require('assert');
const { classify, matchJob, isJobRelated, findTextPart, htmlToText } = require('../src/main/inbox');

assert.strictEqual(classify('نعتذر، لم يتم اختيارك لهذه الوظيفة', 'بخصوص طلبك'), 'rejection');
assert.strictEqual(classify('Unfortunately, you have not been selected.', 'Your application'), 'rejection');
assert.strictEqual(classify('We regret to inform you', ''), 'rejection');
assert.strictEqual(classify('نود دعوتك لإجراء مقابلة شخصية يوم الأحد', ''), 'interview');
assert.strictEqual(classify('Could we schedule a call this week?', 'Re: Landscape Engineer'), 'interview');
assert.strictEqual(classify('حدد لنا موعد مناسب', ''), 'interview');
assert.strictEqual(classify('مرفق لك العرض الوظيفي', 'عرض وظيفي'), 'offer');
assert.strictEqual(classify('Please find attached your offer letter', ''), 'offer');
assert.strictEqual(classify('Thanks, we received your CV', 'Received'), 'info');

const jobs = {
  a: { id: 'a', status: 'applied', email: 'hr@acme.com.sa', messageId: '<abc123@musaed>', subject: 'طلب وظيفة مهندس زراعي - أحمد', title: 'مهندس زراعي', company: 'Acme' },
  b: { id: 'b', status: 'applied', email: 'jobs.company@gmail.com', messageId: '<zzz@x>', subject: 'Application: Landscape Engineer', title: 'Landscape Engineer' },
  c: { id: 'c', status: 'applied', email: 'careers@other.sa', messageId: '', subject: '' }
};
assert.strictEqual(matchJob({ from: 'someone@unrelated.org', inReplyTo: '<ABC123@musaed>', subject: 'x' }, jobs), 'a');
assert.strictEqual(matchJob({ from: 'x@y.com', references: '<q@w> <zzz@x>', subject: '' }, jobs), 'b');
assert.strictEqual(matchJob({ from: 'Recruiter <talent@acme.com.sa>', subject: 'Hello' }, jobs), 'a');   // same company domain
assert.strictEqual(matchJob({ from: 'jobs.company@gmail.com', subject: 'Hi' }, jobs), 'b');            // exact free-mail address
assert.strictEqual(matchJob({ from: 'random@gmail.com', subject: 'Hi' }, jobs), null);                  // no domain match on gmail
assert.strictEqual(matchJob({ from: 'n@n.com', subject: 'RE: Application: Landscape Engineer' }, jobs), 'b');
assert.strictEqual(matchJob({ from: 'n@n.com', subject: 'Newsletter' }, jobs), null);
assert.strictEqual(matchJob({ from: '', subject: '' }, {}), null);

assert.strictEqual(isJobRelated('Interview invitation', ''), true);
assert.strictEqual(isJobRelated('', 'شكراً لإرسال سيرتك الذاتية'), true);
assert.strictEqual(isJobRelated('Weekly newsletter', 'big sale this week'), false);
assert.strictEqual(isJobRelated('معرض الكتاب', 'تخفيضات'), false);

assert.deepStrictEqual(findTextPart({ childNodes: [{ type: 'text/plain', part: '1' }, { type: 'text/html', part: '2' }] }), { part: '1', html: false });
assert.deepStrictEqual(findTextPart({ type: 'text/html' }), { part: '1', html: true });
assert.strictEqual(findTextPart({ childNodes: [{ type: 'application/pdf', part: '2' }] }), null);
assert.ok(!/<|script/.test(htmlToText('<p>Hi</p><script>alert(1)</script>')));
console.log('inbox: all tests passed');
