'use strict';
// Changes words inside the user's own Word file. Every paragraph keeps its
// style, bullets, spacing and font; only the text of chosen paragraphs is swapped.
const zlib = require('zlib');
const { zip } = require('./xlsx');
const { BULLET } = require('./cvlayout');
const MAX = 30 * 1024 * 1024;

function unzip(buf) {
  let e = -1; for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('bad docx');
  let o = buf.readUInt32LE(e + 16); const n = buf.readUInt16LE(e + 10); const out = [];
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(o + 10), size = buf.readUInt32LE(o + 20), nl = buf.readUInt16LE(o + 28), xl = buf.readUInt16LE(o + 30), cl = buf.readUInt16LE(o + 32), at = buf.readUInt32LE(o + 42);
    const name = buf.toString('utf8', o + 46, o + 46 + nl); const s = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28); const raw = buf.subarray(s, s + size);
    if (!name.endsWith('/')) out.push({ name, data: method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw, { maxOutputLength: MAX }) });
    o += 46 + nl + xl + cl;
  }
  return out;
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const dec = (s) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, k) => ENT[k]).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));
const enc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmt = (r) => ((r.match(/<w:rPr>[\s\S]*?<\/w:rPr>/) || [''])[0].replace(/<w:(lang|rFonts|noProof|proofErr|szCs|bCs|iCs)\b[^>]*\/>/g, '').replace(/<w:rPr>\s*<\/w:rPr>/, ''));

async function load(buf) {
  const files = unzip(buf); const f = files.find(x => x.name === 'word/document.xml'); if (!f) throw new Error('bad docx');
  let xml = f.data.toString('utf8'); const blocks = []; const edits = [];
  if (/<w:(ins|del) /.test(xml)) throw new Error('tracked changes');
  const re = /<w:p(?: [^>]*)?>(?:(?!<w:p[ >])[\s\S])*?<\/w:p>/g; let m; let y = 0;
  while ((m = re.exec(xml))) {
    const p = m[0]; const runs = [...p.matchAll(/<w:r(?: [^>]*)?>[\s\S]*?<\/w:r>/g)].filter(r => /<w:t[ >]/.test(r[0]));
    const lines = p.replace(/<w:br[^>]*\/>/g, '\n').replace(/<w:tab\/>/g, '  ').replace(/<w:pPr>[\s\S]*?<\/w:pPr>/, ''); const text = dec(lines.replace(/<[^>]+>/g, ''));
    if (!text.trim()) continue; const list = /<w:numPr\b/.test(p) || /<w:pStyle w:val="[^"]*(?:List|Bullet)/i.test(p);
    const own = !list && BULLET.test(text.trim()[0]) && /^\s*\S\s+\S/.test(text); const lead = own ? text.match(/^\s*\S\s+/)[0] : '';
    const same = runs.length > 0 && runs.every(r => fmt(r[0]) === fmt(runs[0][0])) && !/<w:(drawing|hyperlink|fldChar|sdt|object|pict)\b/.test(p) && !/\n/.test(text);
    // several lines in one paragraph are read as separate lines (only single-line paragraphs are edited)
    for (const [k, t] of text.split('\n').entries()) if (t.trim()) blocks.push({ text: (k ? t : t.slice(lead.length)).replace(/\s+/g, ' ').trim(), bullet: !k && (list || own), cols: 1, col: 0, lead, at: m.index, len: p.length, xml: p, editable: same, lines: [1], y: --y, x: 0 });
  }
  return {
    kind: 'docx', blocks, room() { }, missing: () => [],
    can: (b, t) => b.editable && t.length <= Math.max(b.text.length * 1.04, b.text.length + 2, b.grow || 0),
    set(b, t) {
      let first = true; const v = b.lead + t;
      const p = b.xml.replace(/<w:t(?: [^>]*)?>[\s\S]*?<\/w:t>/g, () => { if (!first) return '<w:t></w:t>'; first = false; return `<w:t xml:space="preserve">${enc(v)}</w:t>`; }).replace(/(<w:t[ >][\s\S]*)<w:tab\/>/g, '$1');
      edits.push({ at: b.at, len: b.len, p }); return true;
    },
    async save() {
      for (const e of edits.sort((a, b) => b.at - a.at)) xml = xml.slice(0, e.at) + e.p + xml.slice(e.at + e.len);
      f.data = Buffer.from(xml, 'utf8'); return zip(files);
    }
  };
}
module.exports = { load };
