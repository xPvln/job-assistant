'use strict';
// Runs the real engine with fake sources, storage and mail: which ads get an email?
const assert = require('assert'); const Module = require('module'); const path = require('path');
const fs = require('fs'); const cvd = fs.mkdtempSync(require('os').tmpdir() + '/cvd-'); fs.copyFileSync(__dirname + '/fixtures/flow.pdf', cvd + '/cv-0123456789ab.pdf'); const mails = [];
const sent = []; const followed = [];
const old = new Date(Date.now() - 30 * 864e5).toISOString();
const state = {
  profile: { cvFile: 'cv-0123456789ab.pdf', cvName: 'Sami CV.pdf', bodyTemplate: 'DEF', facts: { skills: ['Pest Control'] }, titles: ['landscape engineer', 'مهندس زراعي'], exclude: [], cities: ['الرياض', 'riyadh'], maxYears: 5, minSalary: 0, dailyLimit: 25, followupDays: 7, fullName: 'T', subjectTemplate: '{title}' },
  sources: { workable: true }, linkedin: { seen: {} }, ai: { keys: {} }, mail: { user: 'a', pass: 'b' }, replies: [], runs: [],
  jobs: {
    abroad: { id: 'abroad', title: 'Old', text: 'Example Developments is Hiring', city: '', status: 'applied', method: 'إيميل', email: 'hr@old-eg.com', appliedAt: old },
    local: { id: 'local', title: 'Old', text: '', city: 'الرياض', status: 'applied', method: 'إيميل', email: 'hr@old.com', appliedAt: old }
  }
};
const ads = [
  { id: '1', title: 'Landscape Engineer', city: '', text: 'Example Developments is Hiring', emails: ['hr@example-eg.com'] },
  { id: '2', title: 'Landscape Engineer', city: '', text: 'for projects in Saudi Arabia', emails: ['x@gmail.com'] },
  { id: '3', title: 'Landscape Engineer', city: 'Riyadh', text: 'Landscape engineer needed: irrigation systems, pest control, trees and palms care. Primavera P6 and quality control needed, daily reports, soil preparation works.', emails: ['y@gmail.com'] },
  { id: '4', title: 'Landscape Engineer', city: '', text: 'Cairo', emails: ['z@gmail.com'] }
];
const fakes = {
  electron: { net: { isOnline: () => true } },
  './store': { get: () => state, update: f => f(state), cvDir: () => cvd, DEFAULTS: { profile: { bodyTemplate: 'DEF' } } },
  './sources': { workable: async () => ads },
  './mailer': { fill: t => t, sendApplication: async o => { sent.push(o.to); mails.push(o); return { messageId: 'm' }; }, sendFollowup: async o => { followed.push(o.job.email); } },
  './inbox': { checkReplies: async () => [], classify: () => '' },
  './ai': { enabled: () => false }, './browser': { sleep: async () => {} },
  './sources/jadarat': {}, './sources/linkedin': {}, './sources/external': {}, './sources/social': {}, './drivers': {}, './bridge': {}
};
const load = Module._load;
Module._load = function (r, parent, m) { return r in fakes && (r === 'electron' || ['engine.js', 'cvsend.js'].includes(path.basename(parent.filename))) ? fakes[r] : load.call(this, r, parent, m); };
(async () => {
  await require('../src/main/engine').runNow({});
  assert.deepStrictEqual(sent, ['x@gmail.com', 'y@gmail.com']);
  // default: the user's own file, untouched
  assert.ok(mails.every(m => m.cvPath === path.join(cvd, 'cv-0123456789ab.pdf')) && !state.jobs['3'].cvSent);
  assert.ok(/^Dear Hiring Team/.test(mails[1].body) && !/[\u0600-\u06ff]/.test(mails[1].body));
  assert.ok(state.profile.gaps['Primavera P6'] === 1 && !state.profile.gaps['Pest Control'] && !state.profile.gaps['Irrigation Systems']);
  assert.strictEqual(state.jobs['1'].status, 'needs_action');
  assert.strictEqual(state.jobs['4'].status, 'skipped');
  assert.ok(followed.includes('hr@old.com') && !followed.includes('hr@old-eg.com'));
  // turned on: a fitted copy of the same file, remembered with the job
  delete state.jobs['3']; for (const j of Object.values(state.jobs)) j.email = 'other@x.com'; state.profile.cvMode = 'tailor'; mails.length = 0;
  await require('../src/main/engine').runNow({});
  assert.strictEqual(mails.length, 1); assert.ok(mails[0].cvPath !== path.join(cvd, 'cv-0123456789ab.pdf') && fs.existsSync(mails[0].cvPath) && state.jobs['3'].cvSent && state.jobs['3'].cvChanges.length);
  assert.deepStrictEqual(fs.readFileSync(cvd + '/cv-0123456789ab.pdf'), fs.readFileSync(__dirname + '/fixtures/flow.pdf'));
  // no CV file: nothing is sent
  delete state.jobs['3']; state.profile.cvFile = ''; mails.length = 0; await require('../src/main/engine').runNow({});
  assert.strictEqual(mails.length, 0); assert.strictEqual(state.jobs['3'].status, 'error');
  console.log('engine: all tests passed');
})().catch(e => { console.error(e); process.exit(1); });
