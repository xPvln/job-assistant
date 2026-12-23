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
  const { getDocumentProxy } = await import('unpdf');
  const doc = await getDocumentProxy(new Uint8Array(buf), { isEvalSupported: false });
  let out = '';
  for (let i = 1; i <= Math.min(doc.numPages, 6); i++) {
    const { items } = await (await doc.getPage(i)).getTextContent();
    let y = null; let line = [];
    const flush = () => {
      if (!line.length) return;
      const rtl = line.map(t => t.str).join('').match(/[\u0600-\u06ff]/g);
      const all = line.map(t => t.str).join('').match(/[A-Za-z]/g);
      const ar = rtl && rtl.length > (all ? all.length : 0);
      line.sort((p, q) => ar ? q.transform[4] - p.transform[4] : p.transform[4] - q.transform[4]);
      out += line.map((t, k) => { const pr = line[k - 1]; const gap = pr ? (ar ? pr.transform[4] - (t.transform[4] + t.width) : t.transform[4] - (pr.transform[4] + pr.width)) : 0; return (gap > 14 ? '  ' : gap > 1 ? ' ' : '') + t.str; }).join('') + '\n';
      line = [];
    };
    for (const t of items) {
      if (!t.str) continue;
      t.str = t.str.normalize('NFKC');            // letter shapes → plain letters
      if (y !== null && Math.abs(t.transform[5] - y) > 3) flush();
      y = t.transform[5]; line.push(t);
    }
    flush();
  }
  return out;
}

async function read(buf, ext) {
  try { const t = ext === '.pdf' ? await pdfText(buf) : ext === '.docx' ? docxText(buf) : ''; return t.normalize('NFKC').slice(0, 20000); } catch { return ''; }
}
module.exports = { read };
