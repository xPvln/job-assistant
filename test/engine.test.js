'use strict';
// Runs the real engine with fake sources, storage and mail: which ads get an email?
const assert = require('assert'); const Module = require('module'); const path = require('path');
const sent = []; const followed = [];
const old = new Date(Date.now() - 30 * 864e5).toISOString();
const state = {
  profile: { titles: ['landscape engineer', 'مهندس زراعي'], exclude: [], cities: ['الرياض', 'riyadh'], maxYears: 5, minSalary: 0, dailyLimit: 25, followupDays: 7, fullName: 'T', subjectTemplate: '{title}' },
  sources: { workable: true }, linkedin: { seen: {} }, ai: { keys: {} }, mail: { user: 'a', pass: 'b' }, replies: [], runs: [],
  jobs: {
    abroad: { id: 'abroad', title: 'Old', text: 'Example Developments is Hiring', city: '', status: 'applied', method: 'إيميل', email: 'hr@old-eg.com', appliedAt: old },
    local: { id: 'local', title: 'Old', text: '', city: 'الرياض', status: 'applied', method: 'إيميل', email: 'hr@old.com', appliedAt: old }
  }
};
const ads = [
  { id: '1', title: 'Landscape Engineer', city: '', text: 'Example Developments is Hiring', emails: ['hr@example-eg.com'] },
  { id: '2', title: 'Landscape Engineer', city: '', text: 'for projects in Saudi Arabia', emails: ['x@gmail.com'] },
  { id: '3', title: 'Landscape Engineer', city: 'Riyadh', text: '', emails: ['y@gmail.com'] },
  { id: '4', title: 'Landscape Engineer', city: '', text: 'Cairo', emails: ['z@gmail.com'] }
];
const fakes = {
  electron: { net: { isOnline: () => true } },
  './store': { get: () => state, update: f => f(state), cvDir: () => '/' },
  './sources': { workable: async () => ads },
  './mailer': { fill: t => t, sendApplication: async o => { sent.push(o.to); return { messageId: 'm' }; }, sendFollowup: async o => { followed.push(o.job.email); } },
  './inbox': { checkReplies: async () => [], classify: () => '' },
  './ai': { enabled: () => false }, './browser': { sleep: async () => {} },
  './sources/jadarat': {}, './sources/linkedin': {}, './sources/external': {}, './sources/social': {}, './drivers': {}, './bridge': {}
};
const load = Module._load;
Module._load = function (r, parent, m) { return r in fakes && (r === 'electron' || path.basename(parent.filename) === 'engine.js') ? fakes[r] : load.call(this, r, parent, m); };
(async () => {
  await require('../src/main/engine').runNow({});
  assert.deepStrictEqual(sent, ['x@gmail.com', 'y@gmail.com']);
  assert.strictEqual(state.jobs['1'].status, 'needs_action');
  assert.strictEqual(state.jobs['4'].status, 'skipped');
  assert.ok(followed.includes('hr@old.com') && !followed.includes('hr@old-eg.com'));
  console.log('engine: all tests passed');
})().catch(e => { console.error(e); process.exit(1); });
