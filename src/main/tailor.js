'use strict';
// Fits the user's own CV file to one job: same file, same look, same places.
// Only true things: words may only come from the CV itself or from the user's
// own answers. Every new line is checked, and when anything looks wrong the
// original file is used as it is.

const { headingOf, DATE_RANGE, splitList } = require('./cv');
const bank = require('./skillbank');
const AR = /[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufefc]/;
const STOP = new Set('the and for with from that this will your our you are have has not all any who their they its into onto such than then other work working job role company team year years experience experienced strong good skills skill ability knowledge including related support using based new high level across within per etc must should able required requirements responsibilities duties candidate position saudi arabia riyadh jeddah dammam'.split(' '));
const stem = (w) => w.replace(/(ations?|ing|ed|ies|es|s|er|ment)$/, '');
const words = (t) => (String(t).toLowerCase().match(/[a-z][a-z+#.]{2,}/g) || []).map(w => w.replace(/\.+$/, '')).filter(w => !STOP.has(w)).map(stem).filter(w => w.length > 2);
const nrm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim();
const clean = (s) => String(s || '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();

// Which part of the CV each block is: title, summary, bullets of job n, skills.
function analyze(model) {
  const items = []; let sec = 'head'; let job = -1; let seen = 0; let grp = 0; const B = model.blocks;
  const add = (b, kind, extra) => items.push({ id: 'i' + items.length, b, kind, text: b.text, job, grp, ...extra });
  B.forEach((b, i) => {
    const h = !b.bullet && b.cols === 1 && headingOf(b.text); if (h) { sec = h; seen++; job = -1; return; }
    if (sec === 'head') { if (i > 0 && items.every(x => x.kind !== 'title') && !/@|\d{5}/.test(b.text) && !/^(location|address|mobile|phone)/i.test(b.text) && /[a-z]{4}/i.test(b.text) && b.text.length < 160) add(b, 'title'); }
    else if (sec === 'summary') { if (b.text.length > 60) add(b, 'summary'); }
    else if (sec === 'experience') {
      if (!b.bullet && job >= 0 && b.cols === 1 && b.text.length > 25 && /[a-z][.;]$/.test(b.text) && !DATE_RANGE.test(b.text)) { add(b, 'bullet'); return; }     // bullets drawn as shapes
      if (!b.bullet) { grp++; if (DATE_RANGE.test(b.text) || job < 0) job++; else if (B[i + 1] && !B[i + 1].bullet && DATE_RANGE.test(B[i + 1].text)) job++; } else if (job >= 0 && b.text.length > 15) add(b, 'bullet');
    } else if (sec === 'skills') { const parts = splitSkills(b.text); if (parts.list.length > 2) add(b, 'skillList', { sep: parts.sep, list: parts.list }); else if (b.text.length < 60 && !/:/.test(b.text)) add(b, 'skill'); }
  });
  for (const it of items) if (it.kind === 'title' && model.kind === 'docx') it.b.grow = 78;       // a centered headline may be a little longer in Word
  // free width: a line may be as long as the longest line of its own kind
  for (const it of items) {
    if (it.kind === 'title') continue;
    const same = items.filter(x => x.b.pg === it.b.pg && x.kind === it.kind && (it.kind !== 'skill' || Math.abs(x.b.x - it.b.x) < 4)); model.room(it.b, Math.max(...same.map(x => x.b.x2 || 0)));
  }
  return { items, sections: seen, text: B.map(b => b.text).join('\n') };
}
function splitSkills(t) { for (const sep of [' • ', ' | ', ', ', ' · ', '; ']) { const l = t.split(sep).map(x => x.trim()); if (l.length > 2 && l.every(x => x && x.length < 60)) return { sep, list: l }; } return { sep: '', list: [t] }; }

function scorer(job) {
  const ad = `${job.title || ''}\n${job.text || ''}`; const want = new Set(bank.find(ad)); const top = new Set(bank.find(job.title)); const f = {}; for (const w of words(ad)) f[w] = (f[w] || 0) + 1;
  return { want, score: (t) => bank.find(t).reduce((n, k) => n + (top.has(k) ? 5 : want.has(k) ? (bank.SOFT.has(k) ? 1 : 3) : 0), 0) + [...new Set(words(t))].reduce((n, w) => n + (f[w] ? Math.min(1.5, 0.4 + 0.2 * f[w]) : 0), 0) };
}

// Everything the user really said or wrote, for checking new wording.
function truth(all, p) {
  const f = p.facts || {}; const skills = [...(f.skills || [])]; const src = [all, p.story, p.about, skills.join('\n'), (p.titles || []).join('\n'), Object.values(p.qa || {}).map(x => (x && x.a) || '').join('\n')].join('\n');
  return { src, nums: new Set((src.match(/\d+(?:[.,]\d+)*/g) || [])), known: new Set([...bank.find(src)].filter(k => !bank.find((f.cannot || []).join('\n')).includes(k))), words: new Set(words(src)), raw: new Set((src.match(/[A-Za-z][A-Za-z0-9+#&.-]*/g) || []).map(w => w.toLowerCase().replace(/[.]+$/, ''))) };
}
function honest(t, orig, T, kind) {
  if (AR.test(t) || /[\u0080-\u00a0]|[*_#`{}<>\[\]]/.test(t)) return false;
  if ((t.match(/\d+(?:[.,]\d+)*/g) || []).some(n => !T.nums.has(n))) return false;
  if ((orig.match(/\d+(?:[.,]\d+)*/g) || []).some(n => !t.includes(n))) return false;              // never lose a number
  if (bank.find(t).some(k => !T.known.has(k))) return false;                                       // a skill nobody mentioned
  if (/\b(I|my|me)\b/.test(t) && !/\b(I|my|me)\b/.test(orig)) return false;
  const caps = (t.match(/(?<=[a-z,;] )[A-Z][A-Za-z0-9+#&-]+/g) || []); if (caps.some(w => !T.raw.has(w.toLowerCase()))) return false;    // names, tools
  if (/\b(expert|guru|world-class|best|certified|award|fluent|led|managed a team)\b/i.test(t) && !new RegExp((t.match(/\b(expert|guru|world-class|best|certified|award|fluent|led|managed a team)\b/i) || [''])[0], 'i').test(T.src)) return false;
  const o = new Set(words(orig)); const w = [...new Set(words(t))]; const kept = w.filter(x => o.has(x)).length;
  if (kind === 'bullet' && (kept < 0.45 * o.size || w.filter(x => !o.has(x) && !T.words.has(x)).length > 3)) return false;
  if (kind === 'summary' && w.filter(x => !T.words.has(x)).length > 0.25 * w.length) return false;
  return true;
}

// The headline: the wanted job title first, when it is one the user really goes for.
function titleFor(it, job, p, T) {
  const parts = it.text.split(' | '); const want = nrm(job.title); const mine = [...new Set([...parts, ...(p.titles || []).filter(t => !AR.test(t))].map(clean).filter(Boolean))];
  const hit = mine.filter(t => { const n = nrm(t); return n && (` ${want} `.includes(` ${n} `) || words(n).length > 1 && words(n).every(w => words(want).includes(w))); }).sort((a, b) => b.length - a.length)[0];
  if (!hit || nrm(parts[0]) === nrm(hit)) return [];
  const rest = parts.filter(x => nrm(x) !== nrm(hit)); const cased = parts[0] === parts[0].toUpperCase() ? hit.toUpperCase() : hit.replace(/\b[a-z]/g, c => c.toUpperCase());
  if (parts.length === 1) return [cased];
  return [[cased, ...rest].join(' | '), [cased, ...rest.slice(0, parts.length - 1)].join(' | '), [cased, ...rest.slice(0, parts.length - 2)].join(' | ')];
}

async function tailor(model, job, p, { rewrite = null } = {}) {
  const A = analyze(model); const letters = (A.text.match(/[A-Za-z]/g) || []).length;
  if (AR.test(A.text) && (A.text.match(/[\u0600-\u06ff]/g) || []).length > letters * 0.1) return { ok: false, why: 'arabic' };
  if (letters < 200 || A.sections < 2 || !A.items.length) return { ok: false, why: 'unreadable' };
  const S = scorer(job); const T = truth(A.text, p); const next = new Map(); const put = (it, t) => { t = clean(t); if (t && t !== it.text && model.can(it.b, t)) { next.set(it, t); return true; } return false; };

  // 1) wording (needs the free AI key), always within the same number of lines
  const ed = A.items.filter(x => x.b.editable);
  if (rewrite) {
    const ask = ed.filter(x => x.kind === 'summary' || x.kind === 'bullet').slice(0, 40).map(x => ({ id: x.id, kind: x.kind, text: x.text, max: Math.round(x.text.length * (x.b.lines.length > 1 ? 1.02 : Math.max(1, Math.min(1.35, ((x.b.right || 0) - x.b.x) / ((x.b.x2 || 1) - x.b.x || 1))))) }));
    const r = await rewrite({ job, items: ask }).catch(() => null);
    for (const c of Array.isArray(r) ? r.slice(0, 60) : []) { const it = ed.find(x => x.id === (c && c.id)); if (!it || typeof c.text !== 'string' || !ask.some(a => a.id === it.id)) continue; const t = clean(c.text); if (honest(t, it.text, T, it.kind)) put(it, t); }
  }
  // 2) headline
  for (const it of ed.filter(x => x.kind === 'title')) for (const t of titleFor(it, job, p, T)) if (put(it, t)) break;
  // 3) the most relevant points first, inside the same job and the same places
  const cur = (it) => next.get(it) || it.text;
  const reorder = (group) => {
    const by = {}; for (const it of group) (by[it.b.lines.length] = by[it.b.lines.length] || []).push(it);
    for (const g of Object.values(by)) {
      if (g.length < 2) continue; const t = g.map(cur); const s = t.map(S.score); const order = t.map((_, i) => i).sort((a, b) => s[b] - s[a] || a - b);
      if (order.every((o, i) => o === i) || !order.every((o, i) => o === i || model.can(g[i].b, t[o]))) continue;
      order.forEach((o, i) => { if (t[o] === g[i].text) next.delete(g[i]); else next.set(g[i], t[o]); });
    }
  };
  for (const j of new Set(ed.filter(x => x.kind === 'bullet').map(x => x.grp))) reorder(ed.filter(x => x.kind === 'bullet' && x.grp === j));
  // 4) skills: ones the user confirmed and the ad asks for replace the least related, then best first
  const mine = [...new Set((p.facts && p.facts.skills || []).map(clean).filter(x => x && !AR.test(x) && x.length < 40))]; const inCv = nrm(A.text);
  const extra = mine.filter(x => !inCv.includes(nrm(x)) && S.score(x) >= 2.5 && !bank.find((p.facts.cannot || []).join('\n')).some(k => bank.find(x).includes(k))).slice(0, 3);
  const sk = ed.filter(x => x.kind === 'skill');
  for (const x of extra) { const low = sk.filter(s => !next.has(s) && S.score(s.text) === 0 && model.can(s.b, x)).pop(); if (low && sk.length > 5) next.set(low, x); }
  reorder(sk);
  for (const it of ed.filter(x => x.kind === 'skillList')) {
    let l = it.list.slice(); for (const x of extra) { const i = l.map((v, k) => [S.score(v), k]).filter(v => v[0] === 0).pop(); if (i && l.length > 5 && !l.includes(x)) l[i[1]] = x; }
    const s = l.map(S.score); const o = l.map((_, i) => i).sort((a, b) => s[b] - s[a] || a - b); put(it, o.map(i => l[i]).join(it.sep));
  }
  if (!next.size) return { ok: true, changed: false, changes: [], analysis: A };
  const changes = []; for (const [it, t] of next) { if (!model.set(it.b, t)) return { ok: false, why: 'fit' }; changes.push({ kind: it.kind, from: it.text, to: t }); }
  return { ok: true, changed: true, changes, analysis: A, buf: await model.save() };
}

// Reads the new file again: nothing important may be missing and nothing Arabic added.
function verify(before, after, changes) {
  const flat = (t) => nrm(t); const a = flat(after); if (AR.test(after)) return 'arabic';
  const same = before.split('\n').map(clean).filter(l => l && !changes.some(c => flat(c.from).includes(flat(l)) || flat(l).includes(flat(c.from).slice(0, 40)) || flat(c.from).split(' ').some((_, i, w) => i % 3 === 0 && w.length > 6 && flat(l).includes(w.slice(i, i + 5).join(' ')) && w.slice(i, i + 5).length === 5)));
  if (same.some(l => flat(l) && !a.includes(flat(l)))) return 'lost: ' + same.find(l => flat(l) && !a.includes(flat(l)));
  for (const c of changes) if (!a.replace(/ /g, '').includes(flat(c.to).replace(/ /g, '').slice(0, 30))) return 'not written: ' + c.to.slice(0, 40);
  return '';
}

async function loadFile(buf, ext) { return ext === '.pdf' ? require('./cvpdf').load(buf) : ext === '.docx' ? require('./cvdocx').load(buf) : null; }

// The whole job: file in → tailored file out, or { ok:false } = send the original.
async function make(buf, ext, job, p, opts = {}) {
  const m = await loadFile(buf, ext); if (!m) return { ok: false, why: 'type' };
  const before = m.blocks.map(b => b.text).join('\n'); const r = await tailor(m, job, p, opts); if (!r.ok || !r.changed) return r;
  const bad = verify(before, (await loadFile(r.buf, ext)).blocks.map(b => b.text).join('\n'), r.changes); if (bad) return { ok: false, why: bad };
  return r;
}

// What this ad wants that the user never mentioned (to ask them about).
function gaps(job, p, cvText) {
  if (!job.text || job.text.length < 120) return []; const f = p.facts || {}; const said = new Set(bank.find([cvText, p.story, p.about, (f.skills || []).join('\n'), (f.cannot || []).join('\n')].join('\n')));
  const no = new Set(p.noSkills || []); return bank.find(job.text).filter(k => !said.has(k) && !no.has(k) && !bank.SOFT.has(k));
}

module.exports = { analyze, tailor, make, verify, gaps, honest, truth, loadFile, AR };
