'use strict';
// Reads the text of the user's own CV (PDF or DOCX) on this device, so the
// interview can start from what is already written. Best effort: '' on failure.
const zlib = require('zlib');
const MAX = 20 * 1024 * 1024;

// Finds one file inside a .docx (zip) without unpacking anything to disk.
function zipEntry(buf, name) {
  let e = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) return null;
  let o = buf.readUInt32LE(e + 16); const n = buf.readUInt16LE(e + 10);
  for (let i = 0; i < n && o + 46 <= buf.length && buf.readUInt32LE(o) === 0x02014b50; i++) {
    const method = buf.readUInt16LE(o + 10), size = buf.readUInt32LE(o + 20), nl = buf.readUInt16LE(o + 28), xl = buf.readUInt16LE(o + 30), cl = buf.readUInt16LE(o + 32), at = buf.readUInt32LE(o + 42);
    if (buf.toString('utf8', o + 46, o + 46 + nl) === name) {
      const s = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28); const raw = buf.subarray(s, s + size);
      return method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: MAX }) : null;
    }
    o += 46 + nl + xl + cl;
  }
  return null;
}

function docxText(buf) {
  const x = zipEntry(buf, 'word/document.xml'); if (!x) return '';
  const ent = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return x.toString('utf8').replace(/<w:p[ >][\s\S]*?<\/w:p>/g, p => (/<w:numPr\b/.test(p) ? '• ' : '') + p + '\n')
    .replace(/<w:tab\/>/g, ' ').replace(/<w:br[^>]*\/>/g, '\n').replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot|apos);/g, (_, k) => ent[k]);
}

async function pdfText(buf) {
  const { getDocumentProxy } = await import('unpdf'); const { rows, reading } = require('./cvlayout');
  const doc = await getDocumentProxy(new Uint8Array(buf), { isEvalSupported: false });
  let out = '';
  for (let i = 1; i <= Math.min(doc.numPages, 6); i++) {
    const page = await doc.getPage(i); const { items } = await page.getTextContent();
    const its = items.filter(t => t.str && t.str.trim()).map(t => ({ text: t.str.normalize('NFKC'), x: t.transform[4], x2: t.transform[4] + t.width, y: t.transform[5], size: Math.abs(t.transform[3]) || t.height || 10 }));
    for (const r of reading(rows(its), page.getViewport({ scale: 1 }).width)) {
      const line = r.segs.flatMap(s => s.items); const all = line.map(t => t.text).join('');
      const ar = (all.match(/[\u0600-\u06ff]/g) || []).length > (all.match(/[A-Za-z]/g) || []).length;   // letter shapes → plain letters
      line.sort((p, q) => (ar ? q.x - p.x : p.x - q.x));
      out += line.map((t, k) => { const pr = line[k - 1]; const gap = pr ? (ar ? pr.x - t.x2 : t.x - pr.x2) : 0; return (gap > 14 ? '  ' : gap > Math.max(0.6, 0.1 * t.size) ? ' ' : '') + t.text; }).join('') + '\n';
    }
  }
  return out;
}

async function read(buf, ext) {
  try { const t = ext === '.pdf' ? await pdfText(buf) : ext === '.docx' ? docxText(buf) : ''; return t.normalize('NFKC').slice(0, 20000); } catch { return ''; }
}
module.exports = { read, zipEntry };
