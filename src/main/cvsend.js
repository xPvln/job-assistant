'use strict';
// Which CV file goes with one application: the user's own file untouched, or a
// copy fitted to the job (when the user turned that on).
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const store = require('./store'); const ai = require('./ai'); const T = require('./tailor'); const cvText = require('./cvtext');

const FILE = /^cv-[0-9a-f]{12}\.(pdf|docx?)$/;
function original(st) { const f = st.profile.cvFile; const p = f && FILE.test(f) ? path.join(store.cvDir(), f) : ''; return p && fs.existsSync(p) ? p : ''; }

// → { path, name, changed, changes[], why }
async function forJob(job, st = store.get()) {
  const p = st.profile; const src = original(st); const base = { path: src, name: p.cvName, changed: false, changes: [], why: '' };
  if (!src || p.cvMode !== 'tailor') return base;
  try {
    const ext = path.extname(src).toLowerCase(); const buf = fs.readFileSync(src);
    const rewrite = ai.enabled(st.ai.keys) && (job.text || '').length > 80 ? (o) => ai.tailorCv(st.ai.keys, p, o) : null;
    const r = await Promise.race([T.make(buf, ext, job, p, { rewrite }), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 120000).unref?.())]);
    if (!r.ok || !r.changed) return { ...base, why: r.ok ? 'same' : r.why };
    const file = path.join(store.cvDir(), 'cv-' + crypto.randomBytes(6).toString('hex') + ext); fs.writeFileSync(file, r.buf, { mode: 0o600 });
    return { ...base, path: file, changed: true, changes: r.changes.map(c => ({ kind: c.kind, from: c.from.slice(0, 400), to: c.to.slice(0, 400) })).slice(0, 30) };
  } catch (e) { return { ...base, why: e.message }; }
}

// Things ads ask for that the user never mentioned → asked in «خلني أعرفك».
let textCache = { file: '', text: '' };
async function noteGaps(job) {
  const st = store.get(); const src = original(st); if (!src || !job.text) return;
  if (textCache.file !== src) textCache = { file: src, text: await cvText.read(fs.readFileSync(src), path.extname(src).toLowerCase()) };
  if (textCache.text.length < 80) return;
  const g = T.gaps(job, st.profile, textCache.text); if (!g.length) return;
  store.update(s => { const G = s.profile.gaps = s.profile.gaps || {}; for (const k of g) G[k] = (G[k] || 0) + 1; });
}

// Old fitted copies: keep those of the latest applications only.
function tidy(keep = 80) {
  try {
    const st = store.get(); const p = st.profile; const used = new Set([p.cvFile, p.cvOrig && p.cvOrig.file].filter(Boolean));
    Object.values(st.jobs).filter(j => j.cvSent).sort((a, b) => String(b.appliedAt || '').localeCompare(String(a.appliedAt || ''))).slice(0, keep).forEach(j => used.add(j.cvSent));
    for (const f of fs.readdirSync(store.cvDir())) if (FILE.test(f) && !used.has(f)) fs.rmSync(path.join(store.cvDir(), f), { force: true });
  } catch { }
}
module.exports = { forJob, original, noteGaps, tidy, FILE };
