'use strict';
// Local-only encrypted store. Nothing here ever leaves the user's device.
// The whole file is encrypted with the OS keychain (DPAPI on Windows,
// Keychain on macOS, libsecret on Linux) through Electron's safeStorage.

const fs = require('fs');
const path = require('path');
const { app, safeStorage } = require('electron');

const FILE = () => path.join(app.getPath('userData'), 'musaed-data.bin');

const DEFAULTS = {
  version: 1,
  onboarded: false,
  profile: {
    fullName: '', email: '', phone: '',
    titles: [],          // job titles / keywords the user wants
    exclude: [],         // words that disqualify an ad (e.g. مشرف)
    cities: [],          // accepted cities
    maxYears: 5,         // max required years the user accepts
    minSalary: 0,        // monthly SAR; 0 = no minimum
    cvFile: '',          // file name inside userData/cv
    cvName: '',          // original name shown to user
    subjectTemplate: '{title} - {name}',
    bodyTemplate: 'السلام عليكم،\nمرفق سيرتي الذاتية للتقديم على وظيفة {title}.\n{name}\n{phone}',
    followupTemplate: 'السلام عليكم،\nأتابع طلبي على وظيفة {title} المرسل بتاريخ {date}. ما زلت مهتماً بالوظيفة وجاهز للمقابلة في أي وقت يناسبكم.\n{name}\n{phone}',
    followupDays: 14,
    dailyLimit: 25,
    yearsExp: 0, noticeDays: 0, expectedSalary: '', nationality: '', degree: true, sce: false,
    linkedinUrl: '', about: '', driving: false, gender: '',
    blocked: [],           // companies to skip (incl. the current employer)
    facts: null, story: '', // from the interview: answers for forms / text for the AI
    interview: null,       // { a: {questionId: answer}, extra: [], edit, done }
    cvRead: null,          // what the app understood from the uploaded CV
    cvMode: 'original',    // 'original' = send the user's file untouched · 'tailor' = fit it to each job
    cvMade: false,         // true when the current CV was made by the app's CV maker
    cvOrig: null,          // { file, name } the user's own file, kept when the app makes another one
    nameEn: '', gaps: {}, asks: [], qa: {}, noSkills: [], // things ads ask about / the user's answers
    cvData: null           // structured CV for the CV builder
  },
  mail: { user: '', pass: '' },  // Gmail address + App Password (encrypted with the file)
  schedule: { days: [0, 3], time: '08:00', autoStart: true },
  sources: { workable: true, jobsArab: true, mourjan: true, jadarat: true, linkedin: true, linkedinPosts: true, x: false, google: true },
  linkedin: { mode: 'auto', accepted: false, easyApply: true, external: true, perRun: 15, applyDaily: 15, connect: true, connectPerRun: 8, connectDaily: 8, inbox: true, autoReply: false, greet: false, greeted: {}, pauseUntil: '', daily: null, seen: {} },
  chrome: { token: '' },   // pairing code for the Chrome extension
  ai: { keys: { gemini: '', groq: '', openrouter: '' } },   // optional free keys (stored like the mail password)
  replies: [],          // replies from companies (Gmail + LinkedIn)
  inboxSince: '',
  excel: { auto: true },  // keep Documents/مساعد التوظيف/تقديماتي.xlsx up to date
  jobs: {},      // id -> job record
  runs: [],      // last runs summary
  lastRunDate: ''
};

let cache = null;

function deepMerge(base, extra) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return extra === undefined ? base : extra;
  const out = { ...base };
  for (const k of Object.keys(extra || {})) {
    out[k] = (k in base) ? deepMerge(base[k], extra[k]) : extra[k];
  }
  return out;
}

function canEncrypt() {
  try { return safeStorage.isEncryptionAvailable(); } catch { return false; }
}

// True only when the OS keychain really protects the key. On Linux without a
// keyring Electron falls back to 'basic_text' (a hard-coded key) which is not
// real protection, so we treat it as unencrypted.
function strongEncrypt() {
  if (!canEncrypt()) return false;
  if (process.platform === 'linux') {
    try { const b = safeStorage.getSelectedStorageBackend(); return !!b && b !== 'basic_text' && b !== 'unknown'; } catch { return false; }
  }
  return true;
}

function readFile(file) {
  const raw = fs.readFileSync(file);
  const text = raw.slice(0, 5).toString() === 'PLAIN' ? raw.slice(5).toString('utf8') : safeStorage.decryptString(raw);
  return deepMerge(structuredClone(DEFAULTS), JSON.parse(text));
}
// Setup must survive every update: if the data file can't be read, use the last
// good copy, and never let empty defaults replace a file we couldn't open.
function load() {
  if (cache) return cache;
  try { cache = readFile(FILE()); try { fs.copyFileSync(FILE(), FILE() + '.bak'); } catch {} return cache; } catch {}
  if (fs.existsSync(FILE())) try { fs.copyFileSync(FILE(), FILE() + '.unreadable'); } catch {}
  try { cache = readFile(FILE() + '.bak'); } catch { cache = structuredClone(DEFAULTS); }
  return cache;
}

let writeTimer = null;
function persistNow() {
  const strong = strongEncrypt();
  // Never write the Gmail App Password to disk unless the OS keychain protects it.
  // Without a keychain it lives in memory only and the user re-enters it next launch.
  const snapshot = strong ? cache : { ...cache, mail: { user: cache.mail.user, pass: '' }, ai: { keys: { gemini: '', groq: '', openrouter: '' } } };
  const text = JSON.stringify(snapshot);
  const data = canEncrypt() ? safeStorage.encryptString(text) : Buffer.concat([Buffer.from('PLAIN'), Buffer.from(text, 'utf8')]);
  fs.mkdirSync(path.dirname(FILE()), { recursive: true });
  const tmp = FILE() + '.tmp';
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  try { fs.chmodSync(tmp, 0o600); } catch {}
  fs.renameSync(tmp, FILE());
}
function save() {
  clearTimeout(writeTimer);
  writeTimer = setTimeout(persistNow, 150);
}
function flush() { clearTimeout(writeTimer); if (cache) persistNow(); }

function get() { return load(); }
function update(fn) { const s = load(); fn(s); save(); return s; }

// What the UI is allowed to see: everything except the mail password.
function publicView() {
  const s = load();
  const v = structuredClone(s);
  v.mail = { user: s.mail.user, hasPass: !!s.mail.pass };
  v.ai = { has: Object.fromEntries(Object.entries(s.ai.keys).map(([k, x]) => [k, !!x])) };
  v.encrypted = strongEncrypt();
  v.passMemoryOnly = !!s.mail.pass && !v.encrypted;   // password kept in RAM only (no keychain)
  return v;
}

function cvDir() { return path.join(app.getPath('userData'), 'cv'); }

function wipeAll() {
  clearTimeout(writeTimer);
  cache = structuredClone(DEFAULTS);
  for (const f of [FILE(), FILE() + '.tmp', FILE() + '.bak', FILE() + '.unreadable']) { try { fs.rmSync(f, { force: true }); } catch {} }
  try { fs.rmSync(cvDir(), { recursive: true, force: true }); } catch {}
  try { fs.rmSync(path.join(app.getPath('userData'), 'photos'), { recursive: true, force: true }); } catch {}   // LinkedIn photo / cover
}

module.exports = { DEFAULTS, get, update, save, flush, publicView, cvDir, wipeAll, canEncrypt, strongEncrypt };
