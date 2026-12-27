'use strict';
// Changes words inside the user's own PDF without touching how it looks: same
// fonts, sizes, places, lines and pictures. Only the letters of chosen lines
// are swapped, using letters that already exist in the file's own fonts.
// Anything it does not fully understand is left exactly as it is.

const { rows, reading, BULLET } = require('./cvlayout');

// ---------- reading a page's drawing commands ----------
const WS = new Set([0, 9, 10, 12, 13, 32]); const DELIM = new Set([...'()<>[]{}/%'].map(c => c.charCodeAt(0)));
function parseOps(b) {
  let i = 0; const ops = []; let args = []; let start = -1;
  const hexv = (c) => (c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1);
  const skip = () => { for (;;) { while (i < b.length && WS.has(b[i])) i++; if (b[i] === 37) { while (i < b.length && b[i] !== 10 && b[i] !== 13) i++; } else return; } };
  const word = () => { const s = i; while (i < b.length && !WS.has(b[i]) && !DELIM.has(b[i])) i++; return Buffer.from(b.subarray(s, i)).toString('latin1'); };
  function value() {
    skip(); const c = b[i];
    if (c === 40) {
      i++; let d = 1; const o = [];
      while (i < b.length) {
        const ch = b[i++];
        if (ch === 92) {
          const e = b[i++]; const m = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 };
          if (m[e] !== undefined) o.push(m[e]);
          else if (e >= 48 && e <= 55) { let v = e - 48; for (let k = 0; k < 2 && b[i] >= 48 && b[i] <= 55; k++) v = v * 8 + b[i++] - 48; o.push(v & 255); }
          else if (e === 13) { if (b[i] === 10) i++; } else if (e !== 10) o.push(e);
        } else if (ch === 40) { d++; o.push(ch); } else if (ch === 41) { if (!--d) break; o.push(ch); } else o.push(ch);
      }
      return { s: o };
    }
    if (c === 60 && b[i + 1] === 60) { i += 2; const d = {}; for (;;) { skip(); if (b[i] === 62 || i >= b.length) { i += 2; return { d }; } const k = value(); d[k && k.n] = value(); } }
    if (c === 60) { i++; const o = []; let h = -1; while (i < b.length && b[i] !== 62) { const v = hexv(b[i++]); if (v < 0) continue; if (h < 0) h = v; else { o.push(h * 16 + v); h = -1; } } i++; if (h >= 0) o.push(h * 16); return { s: o }; }
    if (c === 91) { i++; const a = []; for (;;) { skip(); if (b[i] === 93 || i >= b.length) { i++; return { a }; } a.push(value()); } }
    if (c === 47) { i++; return { n: word().replace(/#([0-9a-f]{2})/gi, (_, x) => String.fromCharCode(parseInt(x, 16))) }; }
    if (c === 93 || c === 62 || c === 41 || c === 123 || c === 125) { i++; return { bad: true }; }
    const w = word(); if (/^[+-]?(\d+\.?\d*|\.\d+)(-\d+)?$/.test(w)) return parseFloat(w);
    return { op: w };
  }
  for (;;) {
    skip(); if (i >= b.length) break; if (start < 0) start = i;
    const v = value();
    if (v && v.op !== undefined) {
      if (v.op === 'true' || v.op === 'false' || v.op === 'null') { args.push(v.op); continue; }
      if (v.op === 'BI') { let k = i; for (; k < b.length; k++) if (b[k] === 69 && b[k + 1] === 73 && WS.has(b[k - 1]) && (k + 2 >= b.length || WS.has(b[k + 2]))) break; i = k + 2; }
      ops.push({ op: v.op, args, start, end: i }); args = []; start = -1;
    } else args.push(v);
  }
  return ops;
}

// ---------- fonts ----------
const NAMES = { space: ' ', period: '.', comma: ',', hyphen: '-', endash: '–', emdash: '—', bullet: '•', colon: ':', semicolon: ';', slash: '/', parenleft: '(', parenright: ')', ampersand: '&', at: '@', plus: '+', percent: '%', quoteright: '’', quoteleft: '‘', quotesingle: "'", quotedbl: '"', underscore: '_', bar: '|', fi: 'fi', fl: 'fl', ff: 'ff', ffi: 'ffi', zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', numbersign: '#', exclam: '!', question: '?', equal: '=', asterisk: '*', periodcentered: '·' };
const u16 = (a) => { let s = ''; for (let k = 0; k + 1 < a.length; k += 2) s += String.fromCharCode(a[k] * 256 + a[k + 1]); return s; };
function cmap(bytes) {
  const m = new Map(); const num = (a) => a.reduce((n, x) => n * 256 + x, 0);
  let vals = [];
  for (const o of parseOps(bytes)) {
    vals = o.args;
    if (o.op === 'endbfchar') for (let k = 0; k + 1 < vals.length; k += 2) { if (vals[k].s && vals[k + 1].s) m.set(num(vals[k].s), u16(vals[k + 1].s)); }
    else if (o.op === 'endbfrange') for (let k = 0; k + 2 < vals.length; k += 3) {
      if (!vals[k].s || !vals[k + 1].s) continue;
      const a = num(vals[k].s), z = Math.min(num(vals[k + 1].s), a + 65535); const t = vals[k + 2];
      for (let c = a; c <= z; c++) { if (t.a) { if (t.a[c - a] && t.a[c - a].s) m.set(c, u16(t.a[c - a].s)); } else if (t.s) { const q = t.s.slice(); let add = c - a; for (let j = q.length - 1; j >= 0 && add; j--) { add += q[j]; q[j] = add & 255; add >>= 8; } m.set(c, u16(q)); } }
    }
  }
  return m;
}

function makeFont(L, ctx, dict, name) {
  const { PDFName, PDFDict, PDFArray, PDFNumber, PDFStream } = L; const N = (s) => PDFName.of(s);
  const get = (d, k) => ctx.lookup(d.get(N(k))); const nstr = (o) => (o instanceof PDFName ? o.decodeText() : '');
  const sub = nstr(get(dict, 'Subtype')); const f = { name, dict, base: nstr(get(dict, 'BaseFont')).replace(/^[A-Z]{6}\+/, ''), two: false, ok: true, w: new Map(), dw: 0, uni: null, seen: new Map() };
  const tu = get(dict, 'ToUnicode'); if (tu instanceof PDFStream) { try { f.uni = cmap(L.decode(tu)); } catch { f.uni = null; } }
  if (sub === 'Type0') {
    f.two = true; if (!/^Identity-H$/.test(nstr(get(dict, 'Encoding')))) f.ok = false;
    const df = ctx.lookup(get(dict, 'DescendantFonts')?.get(0)); const dw = df && get(df, 'DW'); f.dw = dw instanceof PDFNumber ? dw.asNumber() : 1000;
    const W = df && get(df, 'W');
    if (W instanceof PDFArray) for (let k = 0; k < W.size();) {
      const a = ctx.lookup(W.get(k)).asNumber(); const n = ctx.lookup(W.get(k + 1));
      if (n instanceof PDFArray) { for (let j = 0; j < n.size(); j++) f.w.set(a + j, ctx.lookup(n.get(j)).asNumber()); k += 2; }
      else { const v = ctx.lookup(W.get(k + 2)).asNumber(); for (let c = a; c <= n.asNumber() && c < a + 70000; c++) f.w.set(c, v); k += 3; }
    }
    if (!f.uni) f.ok = false;
  } else {
    if (sub === 'Type3') { const fd = get(dict, 'FontDescriptor'); f.base = (fd && nstr(get(fd, 'FontName')).replace(/^[A-Z]{6}\+/, '')) || nstr(get(dict, 'Name')); if (!f.base || !f.uni) f.ok = false; }
    const W = get(dict, 'Widths'); const fc = get(dict, 'FirstChar');
    if (W instanceof PDFArray && fc) for (let j = 0; j < W.size(); j++) f.w.set(fc.asNumber() + j, ctx.lookup(W.get(j)).asNumber()); else { f.ok = false; f.dw = 500; }
    if (sub === 'Type3') { const fm = get(dict, 'FontMatrix'); const k = fm ? ctx.lookup(fm.get(0)).asNumber() * 1000 : 1; for (const [c, v] of f.w) f.w.set(c, v * k); }
    const enc = get(dict, 'Encoding'); const basee = enc instanceof PDFDict ? nstr(get(enc, 'BaseEncoding')) : nstr(enc);
    const td = new TextDecoder(basee === 'MacRomanEncoding' ? 'macintosh' : 'windows-1252'); const map = new Map();
    for (let c = 32; c < 256; c++) map.set(c, td.decode(Uint8Array.of(c)));
    if (enc instanceof PDFDict && get(enc, 'Differences') instanceof PDFArray) { let c = 0; const D = get(enc, 'Differences'); for (let j = 0; j < D.size(); j++) { const v = ctx.lookup(D.get(j)); if (v instanceof PDFNumber) c = v.asNumber(); else { const g = nstr(v); const m = g.match(/^uni([0-9A-F]{4})$/); map.set(c++, NAMES[g] || (g.length === 1 ? g : m ? String.fromCharCode(parseInt(m[1], 16)) : '\ufffd')); } } }
    if (f.uni) { for (const [c, u] of map) if (!f.uni.has(c)) f.uni.set(c, u); } else { f.uni = map; if (!enc) f.ok = f.ok && /^(Helvetica|Arial|Times|Courier|Calibri)/.test(f.base); }
  }
  f.text = (c) => (f.uni && f.uni.get(c)) || '\ufffd';
  f.width = (c) => (f.w.has(c) ? f.w.get(c) : f.dw);
  return f;
}

const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];

// Runs of one drawing stream (a page, or a group inside it).
function readStream(L, ctx, bytes, res, ctm0, env, depth) {
  const { PDFName, PDFDict, PDFStream, PDFArray } = L; const unit = { bytes, ops: parseOps(bytes), edits: new Map() }; env.units.push(unit);
  const sub = (k) => { const d = res && ctx.lookup(res.get(PDFName.of(k))); return d instanceof PDFDict ? d : null; };
  const fonts = {}; const fontOf = (n) => { if (!(n in fonts)) { const d = sub('Font') && ctx.lookup(sub('Font').get(PDFName.of(n))); fonts[n] = null; if (d) { let f = env.fonts.find(q => q.dict === d); if (!f) { f = makeFont(L, ctx, d, n); env.fonts.push(f); } fonts[n] = f; } } return fonts[n]; };
  let g = { ctm: ctm0, tc: 0, tw: 0, th: 1, tl: 0, font: null, fn: '', fs: 1, rise: 0, color: '', tr: 0 }; const st = []; let tm = [1, 0, 0, 1, 0, 0]; let tlm = tm; const marks = [];
  const num = (v) => (typeof v === 'number' ? v : 0);
  const td = (x, y) => { tlm = mul([1, 0, 0, 1, x, y], tlm); tm = tlm; };
  const show = (idx, parts) => {
    const f = g.font; if (!f) return; const m = mul(tm, g.ctm); let tx = 0; const glyphs = [];
    for (const p of parts) {
      if (typeof p === 'number') { tx -= p / 1000 * g.fs * g.th; continue; } if (!p.s) continue;
      for (let k = 0; k < p.s.length; k += f.two ? 2 : 1) {
        const c = f.two ? p.s[k] * 256 + (p.s[k + 1] || 0) : p.s[k]; const w = f.width(c) / 1000 * g.fs * g.th; const u = f.text(c);
        glyphs.push({ c, u, tx, tw: w }); f.seen.set(u, f.seen.get(u) || new Map()); const q = f.seen.get(u); q.set(c, (q.get(c) || 0) + 1);
        tx += w + (g.tc + (!f.two && c === 32 ? g.tw : 0)) * g.th;
      }
    }
    const run = { unit, idx, font: f, fn: g.fn, fonts, fontOf, fs: g.fs, th: g.th, tc: g.tc, tw: g.tw, x0: m[4] + g.rise * m[2], y: m[5] + g.rise * m[3], sx: m[0], size: Math.abs(m[3]) * g.fs, flat: Math.abs(m[1]) < 1e-3 && m[0] > 0 && m[3] > 0, color: g.color, tr: g.tr, glyphs, adv: tx, locked: marks.some(Boolean) || depth > 0 && env.shared, resFonts: sub('Font') };
    for (const q of glyphs) { q.run = run; q.x = run.x0 + q.tx * m[0]; q.w = q.tw * m[0]; }
    if (glyphs.length) env.runs.push(run); tm = mul([1, 0, 0, 1, tx, 0], tm);
  };
  unit.ops.forEach((o, i) => {
    const a = o.args;
    switch (o.op) {
      case 'q': st.push({ ...g }); break; case 'Q': if (st.length) g = st.pop(); break;
      case 'cm': g.ctm = mul(a.map(num), g.ctm); break;
      case 'BT': tm = tlm = [1, 0, 0, 1, 0, 0]; break;
      case 'Tf': g.font = a[0] && fontOf(a[0].n); g.fn = a[0] && a[0].n; g.fs = num(a[1]); break;
      case 'Tc': g.tc = num(a[0]); break; case 'Tw': g.tw = num(a[0]); break; case 'Tz': g.th = num(a[0]) / 100; break; case 'TL': g.tl = num(a[0]); break; case 'Ts': g.rise = num(a[0]); break; case 'Tr': g.tr = num(a[0]); break;
      case 'Td': td(num(a[0]), num(a[1])); break; case 'TD': g.tl = -num(a[1]); td(num(a[0]), num(a[1])); break; case 'T*': td(0, -g.tl); break;
      case 'Tm': tlm = tm = a.map(num); break;
      case 'Tj': show(i, a); break; case 'TJ': show(i, (a[0] && a[0].a) || []); break;
      case "'": td(0, -g.tl); show(i, a); break; case '"': g.tw = num(a[0]); g.tc = num(a[1]); td(0, -g.tl); show(i, a.slice(2)); break;
      case 'g': case 'rg': case 'k': case 'sc': case 'scn': g.color = o.op + JSON.stringify(a); break;
      case 'BMC': marks.push(false); break; case 'EMC': marks.pop(); break;
      case 'BDC': { let p = a[1]; if (p && p.n) { const pr = sub('Properties') && ctx.lookup(sub('Properties').get(PDFName.of(p.n))); marks.push(!!(pr instanceof PDFDict && pr.get(PDFName.of('ActualText')))); } else marks.push(!!(p && p.d && p.d.ActualText)); break; }
      case 'Do': {
        const xd = sub('XObject'); const ref = xd && a[0] && xd.get(PDFName.of(a[0].n)); const x = ref && ctx.lookup(ref);
        if (!(x instanceof PDFStream) || depth > 4 || String(x.dict.get(PDFName.of('Subtype'))) !== '/Form') break;
        if (env.forms.has(x)) { env.twice = true; break; } env.forms.add(x);
        const mx = ctx.lookup(x.dict.get(PDFName.of('Matrix'))); const M = mx instanceof PDFArray ? mx.asArray().map(v => ctx.lookup(v).asNumber()) : [1, 0, 0, 1, 0, 0];
        const r2 = ctx.lookup(x.dict.get(PDFName.of('Resources'))) || res;
        const u = readStream(L, ctx, L.decode(x), r2, mul(M, g.ctm), env, depth + 1); u.form = { stream: x, ref }; break;
      }
    }
  });
  return unit;
}

async function lib() { const P = require('pdf-lib'); return { ...P, decode: (s) => (s instanceof P.PDFRawStream ? P.decodePDFRawStream(s).decode() : s.getUnencodedContents ? s.getUnencodedContents() : s.getContents()) }; }

const cleanU = (s) => String(s).normalize('NFKC').replace(/[\u200b-\u200f\u2066-\u2069\ufeff\u00ad]/g, '');

// Opens the file: pages → rows → segments, each segment knows its letters.
async function open(buf) {
  const L = await lib(); const doc = await L.PDFDocument.load(buf, { updateMetadata: false }); const ctx = doc.context; const N = (s) => L.PDFName.of(s);
  const pages = doc.getPages().slice(0, 6).map((page, pi) => {
    const env = { units: [], fonts: [], runs: [], forms: new Set(), shared: false };
    const c = page.node.Contents(); const list = c instanceof L.PDFArray ? c.asArray().map(r => ctx.lookup(r)) : c ? [c] : [];
    const parts = []; for (const s of list) parts.push(Buffer.from(L.decode(s)), Buffer.from('\n'));
    const main = readStream(L, ctx, Buffer.concat(parts), page.node.Resources(), [1, 0, 0, 1, 0, 0], env, 0);
    const width = page.getWidth(); const items = [];
    for (const r of env.runs) {
      if (!r.flat) continue;
      for (const g of r.glyphs) { let t = cleanU(g.u); if (/[\ue000-\uf0a6\uf0a8-\uf0b6\uf0b8-\uf8ff]/.test(t)) t = '\ufffd'; if (!t && g.w > 0.05 * r.size) t = '\ufffd'; if (t) items.push({ x: g.x, x2: g.x + Math.max(0, g.w), y: r.y, size: r.size, text: t, g }); }
    }
    // letters → words of one segment, spaces rebuilt from the gaps
    const rs = reading(rows(items), width);
    for (const r of rs) for (const s of r.segs) {
      let t = ''; let pr = null; s.chars = [];
      for (const it of s.items) {
        if (pr && it.x - pr.x2 > 0.17 * it.size && !/\s$/.test(t)) { t += ' '; s.chars.push(null); }
        t += it.text; for (let k = 0; k < it.text.length; k++) s.chars.push(it.g); pr = it;
      }
      s.text = t; s.page = pi;
    }
    return { page, main, env, rows: rs, width };
  });
  return { L, doc, ctx, N, pages };
}

// ---------- writing ----------
const SAME = { '’': "'", "'": '’', '–': '-', '—': '–', '‘': "'", '“': '"', '”': '"' };
function glyphFor(run, ch) {
  const cands = [run.font]; const fd = run.resFonts;
  if (fd) for (const k of fd.keys()) { const f = run.fontOf(k.decodeText()); if (f && f !== run.font && f.base === run.font.base && f.ok) cands.push(f); }
  for (const c of [ch, SAME[ch]].filter(Boolean)) for (const f of cands) { const q = f.seen.get(c); if (q) { const code = [...q].sort((a, b) => b[1] - a[1])[0][0]; return { f, code, w: f.width(code) / 1000 }; } }
  return null;
}
function resName(run, f) { if (f === run.font) return run.fn; for (const k of run.resFonts.keys()) if (run.fontOf(k.decodeText()) === f) return k.decodeText(); return null; }
const n5 = (v) => { const s = v.toFixed(4).replace(/\.?0+$/, ''); return s === '-0' || s === '' ? '0' : s; };

// One line that can take new words: { a, b } = range of characters in the segment.
function lineInfo(seg, a, b) {
  const gl = seg.chars.slice(a, b).filter(Boolean); if (!gl.length) return null;
  const uniq = [...new Set(gl)]; const r0 = uniq[0].run;
  const ok = uniq.every(g => g.run.font.ok && g.run.font.base === r0.font.base && Math.abs(g.run.fs * g.run.sx - r0.fs * r0.sx) < 0.05 && g.run.color === r0.color && g.run.tr === r0.tr && !g.run.locked && g.run.unit === r0.unit && Math.abs(g.run.y - r0.y) < 0.2) && !/\ufffd/.test(seg.text.slice(a, b));
  const vis = uniq.filter(g => g.u.trim()); let doubled = false; const ls = []; const sp = [];
  for (let k = 1; k < vis.length; k++) { const gap = vis[k].x - (vis[k - 1].x + vis[k - 1].w); if (gap < -0.5 * r0.size) doubled = true; }
  for (let k = a + 1; k < b; k++) { const p = seg.chars[k - 1], q = seg.chars[k]; if (p && q && p !== q && seg.text[k - 1] !== ' ' && seg.text[k] !== ' ') ls.push(q.x - p.x - p.w); }
  for (let k = a + 1; k < b - 1; k++) if (seg.text[k] === ' ') { const p = seg.chars[k - 1]; let j = k + 1; while (j < b && !(seg.chars[j] && seg.text[j] !== ' ')) j++; const q = seg.chars[j]; if (p && q && seg.text[k - 1] !== ' ') sp.push(q.x - p.x - p.w); }
  const med = (v) => (v.length ? v.sort((x, y) => x - y)[v.length >> 1] : 0);
  const last = vis[vis.length - 1] || uniq[uniq.length - 1]; const first = vis[0] || uniq[0];
  return { seg, a, b, uniq, run: first.run, ok: ok && !doubled, x: first.x, x2: last.x + last.w, ls: med(ls), sp: med(sp) || 0.27 * r0.size, spMin: sp[0], spMax: sp[sp.length - 1], size: r0.size };
}
function measure(line, text, sp = line.sp) {
  const k = line.run.fs * line.run.sx * line.run.th; let w = 0; const out = [];
  for (const ch of text) { if (ch === ' ' || ch === '\u00a0') { out.push({ sp: true, x: w }); w += sp - line.ls; w += line.ls; continue; } const g = glyphFor(line.run, ch); if (!g) return null; out.push({ ...g, x: w }); w += g.w * k + line.ls; }
  return { w: w - line.ls, out };
}
// Breaks new text into exactly the same number of lines; null when it does not fit.
function fit(lines, text, right, wide) {
  // a separator stays with the word before it, so no line starts with one
  const words = text.trim().replace(/ ([•|·]) /g, wide ? '\u00a0\u00a0$1\u00a0 ' : '\u00a0$1 ').split(/[ \t\n]+/); const res = []; let cur = '';
  const natural = lines.length > 1 ? Math.min(...lines.map(l => l.sp)) : lines[0].sp;
  for (const w of words) {
    const l = lines[res.length]; if (!l) return null; const t = cur ? cur + ' ' + w : w; const m = measure(l, t, natural); if (!m) return null;
    if (m.w > right - l.x + 0.8) { if (!cur) return null; res.push(cur); cur = w; const l2 = lines[res.length]; if (!l2) return null; const m2 = measure(l2, w, natural); if (!m2 || m2.w > right - l2.x) return null; } else cur = t;
  }
  if (cur) res.push(cur);
  return res.length === lines.length ? { parts: res, natural } : null;
}

function writeLine(pg, line, text, { center = false, stretchTo = 0, sp = line.sp } = {}) {
  let m = measure(line, text, sp); if (!m) return false; const gaps = (text.match(/[ \u00a0]/g) || []).length;
  if (stretchTo && gaps) { const extra = (stretchTo - line.x - m.w) / gaps; if (extra > -0.05 * line.size && extra < 0.9 * line.size) m = measure(line, text, sp + extra); }
  const x = center ? (line.x + line.x2) / 2 - m.w / 2 : line.x; const kill = new Set(line.uniq); const runs = [...new Set(line.uniq.map(g => g.run))];
  for (const r of runs) { r.keep = (r.keep || r.glyphs.map(g => ({ f: r.font, code: g.c, tx: g.tx, g }))).filter(q => !q.g || !kill.has(q.g)); pg.touched.add(r); }
  const r = line.run; for (const o of m.out) { let g = o; if (o.sp) { g = glyphFor(r, ' '); if (!g) continue; } r.keep.push({ f: g.f, code: g.code, tx: (x + o.x - r.x0) / r.sx }); }
  return true;
}

function emit(r) {
  const o = r.unit.ops[r.idx]; let s = ''; if (o.op === "'") s = 'T* '; else if (o.op === '"') s = `${n5(o.args[0])} Tw ${n5(o.args[1])} Tc T* `;
  const gl = r.keep.sort((a, b) => a.tx - b.tx); let tx = 0; let f = r.font; let arr = ''; let hex = '';
  const adj = (to) => { const d = -(to - tx) / (r.fs * r.th) * 1000; if (Math.abs(d) > 0.01) { if (hex) { arr += `<${hex}>`; hex = ''; } arr += ' ' + n5(d) + ' '; tx = to; } };
  const flush = () => { if (hex) { arr += `<${hex}>`; hex = ''; } if (arr) s += `[${arr}] TJ `; arr = ''; };
  for (const g of gl) {
    if (g.f !== f) { flush(); f = g.f; s += `/${resName(r, f)} ${n5(r.fs)} Tf `; }
    adj(g.tx); hex += g.code.toString(16).padStart(f.two ? 4 : 2, '0'); tx += f.width(g.code) / 1000 * r.fs * r.th + (r.tc + (!f.two && g.code === 32 ? r.tw : 0)) * r.th;
  }
  if (f !== r.font) { flush(); s += `/${r.fn} ${n5(r.fs)} Tf `; }
  adj(r.adv); flush(); return s;
}

async function save(D) {
  const { L, ctx, N, doc } = D;
  for (const pg of D.pages) {
    if (!pg.touched || !pg.touched.size) continue; for (const r of pg.touched) r.unit.edits.set(r.idx, emit(r));
    for (const u of pg.env.units) {
      if (!u.edits.size) continue; const out = []; let at = 0; const src = Buffer.from(u.bytes);
      for (const [i, t] of [...u.edits].sort((a, b) => a[0] - b[0])) { const o = u.ops[i]; out.push(src.subarray(at, o.start), Buffer.from(t, 'latin1')); at = o.end; }
      out.push(src.subarray(at)); const st = ctx.flateStream(Buffer.concat(out));
      if (u === pg.main) pg.page.node.set(N('Contents'), ctx.register(st));
      else { for (const [k, v] of u.form.stream.dict.entries()) if (!['/Length', '/Filter', '/DecodeParms'].includes(String(k))) st.dict.set(k, v); ctx.assign(u.form.ref, st); }
    }
  }
  return Buffer.from(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }));
}

// ---------- the CV as blocks of text that can take new words ----------
function wideSep(s, a, b, sp) {
  for (let k = a + 1; k < b - 1; k++) if (/[•|·]/.test(s.text[k])) { let i = k - 1; while (i > a && (!s.chars[i] || s.text[i] === ' ')) i--; const p = s.chars[i], q = s.chars[k]; if (p && q && q.x - p.x - p.w > 1.6 * sp) return true; }
  return false;
}
async function load(buf) {
  const D = await open(buf); const blocks = [];
  for (const pg of D.pages) {
    pg.touched = new Set(); if (pg.env.twice) pg.frozen = true;
    for (const r of pg.rows) r.segs.forEach((s, col) => {
      const lead = s.text.match(/^\s*/)[0].length; const m = BULLET.test(s.text.trim()[0] || '') && /^\s*\S\s*\S/.test(s.text) && !/^\s*[-–*]\S/.test(s.text) ? s.text.match(/^\s*\S\s*/)[0].length : 0;
      const a = m || lead; const b = s.text.replace(/\s+$/, '').length;
      const line = lineInfo(s, a, b); if (!line) return;
      blocks.push({ pg, row: r, col, cols: r.segs.length, bullet: !!m, wide: wideSep(s, a, b, line.sp), text: s.text.slice(a, b).replace(/\s+/g, ' '), lines: [line], x: line.x, x2: line.x2, y: r.y, size: line.size });
    });
  }
  // wrapped lines belong to the line above them
  const out = [];
  for (const b of blocks) {
    const p = [...out].reverse().find(q => q.pg === b.pg && Math.abs(q.x - b.x) < 2.5 && q.y > b.y && !(q.x2 < b.x || b.x2 < q.x)); const last = p && p.lines[p.lines.length - 1];
    if (p && !b.bullet && b.cols === 1 && p.cols <= 1 && Math.abs(p.size - b.size) < 0.1 && p.y - b.y < 1.75 * b.size && out[out.length - 1] === p && last.run.font.base === b.lines[0].run.font.base && (p.bullet || (!/[.;:]$/.test(p.text) && last.x2 - last.x > 0.55 * (b.pg.width - 2 * Math.min(p.x, 60))))) { p.lines.push(b.lines[0]); p.text += ' ' + b.text; p.y = b.y; p.x2 = Math.max(p.x2, b.x2); } else out.push(b);
  }
  for (const b of out) {
    b.editable = !b.pg.frozen && b.lines.every(l => l.ok); const L1 = b.lines; b.centered = !b.bullet && b.cols === 1 && Math.abs((b.x + b.x2) / 2 - b.pg.width / 2) < 0.03 * b.pg.width && b.x > 60;
    const body = L1.slice(0, -1); b.justified = body.length > 0 && body.every(l => Math.abs(l.x2 - body[0].x2) < 1.5) && body.some(l => l.spMax > 1.12 * (L1[L1.length - 1].sp || l.spMax));
    b.right = b.x2;
  }
  // the page's own text width: centered lines never grow past it
  for (const pg of D.pages) { const L1 = Math.min(...out.filter(b => b.pg === pg).map(b => b.x)); const R1 = Math.max(...out.filter(b => b.pg === pg).map(b => b.x2)); for (const b of out) if (b.pg === pg && b.centered) b.right = b.x + (R1 - L1); }
  return {
    kind: 'pdf', blocks: out,
    room(b, right) { if (!b.centered) b.right = Math.max(b.right, Math.min(right, b.pg.width - 18)); },
    can(b, text) { if (!b.editable) return false; const f = fit(b.lines, text, b.right, b.wide); return !!f && !(b.lines.length > 1 && f.parts[f.parts.length - 1].length < 3); },
    missing(b, text) { return [...new Set([...text].filter(c => c !== ' ' && !glyphFor(b.lines[0].run, c)))]; },
    set(b, text) {
      const f = fit(b.lines, text, b.right, b.wide); if (!f) return false;
      return f.parts.every((t, i) => writeLine(b.pg, b.lines[i], t, { center: b.centered, stretchTo: b.justified && i < f.parts.length - 1 ? b.lines[0].x2 : 0, sp: b.lines.length > 1 ? f.natural : b.lines[i].sp }));
    },
    save: () => save(D)
  };
}

module.exports = { load, parseOps };
