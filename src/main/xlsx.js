'use strict';
// Minimal, dependency-free .xlsx writer (stored zip + SpreadsheetML).
// Strings are written as inline strings, so nothing is ever treated as a formula.

const zlib = require('zlib');

// ---- zip (deflate) ----
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

function zip(files) { // files: [{name, data:Buffer}]
  const local = [], central = []; let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const comp = zlib.deflateRawSync(f.data);
    const crc = crc32(f.data);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8);
    h.writeUInt16LE(0, 10); h.writeUInt16LE(0x21, 12); h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(f.data.length, 22); h.writeUInt16LE(name.length, 26); h.writeUInt16LE(0, 28);
    local.push(h, name, comp);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
    c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(f.data.length, 24);
    c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += h.length + name.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}

// ---- sheet xml ----
const esc = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').slice(0, 32000);
const col = (i) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

// styles: 0 normal, 1 header, 2 wrap, 3 status ok, 4 status warn, 5 status bad, 6 status muted, 7 big number, 8 title
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="20"/><color rgb="FF0D7A6F"/><name val="Calibri"/></font><font><b/><sz val="16"/><name val="Calibri"/></font></fonts>
<fills count="7"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF0D7A6F"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFDCF7E6"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFFF3D6"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFDE8E6"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFEEF1F4"/></patternFill></fill></fills>
<borders count="2"><border/><border><left style="thin"><color rgb="FFE2E6EA"/></left><right style="thin"><color rgb="FFE2E6EA"/></right><top style="thin"><color rgb="FFE2E6EA"/></top><bottom style="thin"><color rgb="FFE2E6EA"/></bottom></border></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="9">
<xf xfId="0" borderId="1" applyBorder="1"><alignment vertical="center" readingOrder="2"/></xf>
<xf xfId="0" fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center" readingOrder="2"/></xf>
<xf xfId="0" borderId="1" applyBorder="1"><alignment wrapText="1" vertical="center" readingOrder="2"/></xf>
<xf xfId="0" fontId="2" fillId="3" borderId="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
<xf xfId="0" fontId="2" fillId="4" borderId="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
<xf xfId="0" fontId="2" fillId="5" borderId="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
<xf xfId="0" fontId="0" fillId="6" borderId="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
<xf xfId="0" fontId="4" borderId="1" applyFont="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
<xf xfId="0" fontId="3" applyFont="1"><alignment vertical="center" readingOrder="2"/></xf>
</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

// cell: string | number | {v, s}
function sheetXml({ rows, widths = [], header = true, filter = true }) {
  const out = [];
  rows.forEach((r, ri) => {
    const cells = r.map((c, ci) => {
      const o = (c && typeof c === 'object') ? c : { v: c };
      const s = o.s ?? (header && ri === 0 ? 1 : 0);
      const ref = col(ci) + (ri + 1);
      if (typeof o.v === 'number' && isFinite(o.v)) return `<c r="${ref}" s="${s}"><v>${o.v}</v></c>`;
      return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(o.v)}</t></is></c>`;
    }).join('');
    out.push(`<row r="${ri + 1}"${header && ri === 0 ? ' ht="24" customHeight="1"' : ''}>${cells}</row>`);
  });
  const ncol = Math.max(1, ...rows.map(r => r.length));
  const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
  const pane = header ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : '';
  const af = header && filter && rows.length > 1 ? `<autoFilter ref="A1:${col(ncol - 1)}${rows.length}"/>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView rightToLeft="1" workbookViewId="0">${pane}</sheetView></sheetViews>${cols}<sheetData>${out.join('')}</sheetData>${af}</worksheet>`;
}

function build(sheets) { // [{name, rows, widths, header, filter}]
  const n = sheets.length;
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: STYLES },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) }))
  ];
  return zip(files.map(f => ({ name: f.name, data: Buffer.from(f.data, 'utf8') })));
}

// ---- the app's workbook ----
const LABEL = { applied: 'تم التقديم', skipped: 'تم التخطي', needs_action: 'يحتاجك', error: 'خطأ', replied: 'ردّوا', interview: 'مقابلة', rejected: 'اعتذروا', offer: 'عرض وظيفي' };
const STATUS_STYLE = { applied: 3, needs_action: 4, error: 5, skipped: 6, replied: 3, interview: 3, offer: 3, rejected: 5 };
const d10 = (s) => (s || '').slice(0, 10);

function jobsWorkbook(jobs, runs = [], replies = []) {
  const all = Object.values(jobs).sort((a, b) => (b.appliedAt || b.seenAt || '').localeCompare(a.appliedAt || a.seenAt || ''));
  const applied = all.filter(j => ['applied', 'replied', 'interview', 'offer', 'rejected'].includes(j.status));
  const needs = all.filter(j => j.status === 'needs_action');

  const appliedRows = [['#', 'تاريخ التقديم', 'المسمى الوظيفي', 'الشركة', 'المدينة', 'المصدر', 'طريقة التقديم', 'أُرسل إلى', 'الحالة', 'تاريخ المتابعة', 'الرابط']];
  applied.forEach((j, i) => appliedRows.push([i + 1, d10(j.appliedAt), j.title, j.company, j.city, j.source, j.method || '', j.email || '', { v: LABEL[j.status] || j.status, s: STATUS_STYLE[j.status] ?? 0 }, d10(j.followedUpAt), j.extUrl || j.url || '']));

  const allRows = [['التاريخ', 'المسمى الوظيفي', 'الشركة', 'المدينة', 'المصدر', 'الحالة', 'السبب', 'الرابط']];
  for (const j of all) allRows.push([d10(j.appliedAt || j.seenAt), j.title, j.company, j.city, j.source, { v: LABEL[j.status] || j.status, s: STATUS_STYLE[j.status] ?? 0 }, j.reason || '', j.url || '']);

  const now = new Date().toLocaleString('ar-SA-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' });
  const sum = [
    [{ v: 'مساعد التوظيف · ملخص التقديمات', s: 8 }],
    [{ v: 'آخر تحديث: ' + now, s: 0 }],
    [''],
    [{ v: 'البند', s: 1 }, { v: 'العدد', s: 1 }],
    ['تم التقديم', { v: applied.length, s: 7 }],
    ['يحتاجك', { v: needs.length, s: 7 }],
    ['تم التخطي (ما تناسب شروطك)', { v: all.filter(j => j.status === 'skipped').length, s: 7 }],
    ['أخطاء', { v: all.filter(j => j.status === 'error').length, s: 7 }],
    ['متابعات مرسلة', { v: applied.filter(j => j.followedUpAt).length, s: 7 }],
    ['مقابلات', { v: all.filter(j => j.status === 'interview').length, s: 7 }],
    ['ردود الشركات', { v: replies.length, s: 7 }],
    ['كل الوظايف اللي شفتها', { v: all.length, s: 7 }],
    [''],
    [{ v: 'آخر الجولات', s: 1 }, { v: 'قدّمت', s: 1 }, { v: 'يحتاجك', s: 1 }, { v: 'لقيت', s: 1 }],
    ...runs.slice(0, 15).map(r => [d10(r.at) + (r.offline ? ' (بدون إنترنت)' : ''), r.applied, r.needs, r.found])
  ];

  return build([
    { name: 'الملخص', rows: sum, widths: [34, 12, 12, 12], header: false },
    { name: 'التقديمات', rows: appliedRows, widths: [5, 13, 32, 26, 12, 14, 16, 28, 12, 13, 50] },
    { name: 'يحتاجك', rows: [['التاريخ', 'المسمى الوظيفي', 'الشركة', 'المدينة', 'المصدر', 'وش المطلوب', 'الرابط'], ...needs.map(j => [d10(j.seenAt), j.title, j.company, j.city, j.source, j.reason || '', j.url || ''])], widths: [13, 32, 26, 12, 14, 36, 50] },
    { name: 'الردود', rows: [['التاريخ', 'القناة', 'من', 'الموضوع', 'النوع', 'الرسالة'], ...replies.map(r => [d10(r.date), r.channel === 'linkedin' ? 'LinkedIn' : 'إيميل', r.from || '', r.subject || '', ({ interview: 'مقابلة', rejection: 'اعتذار', offer: 'عرض', info: 'رد' })[r.kind] || 'رد', (r.text || '').slice(0, 1500)])], widths: [13, 10, 30, 30, 10, 80] },
    { name: 'كل الوظايف', rows: allRows, widths: [13, 32, 26, 12, 14, 14, 40, 50] }
  ]);
}

module.exports = { zip, build, jobsWorkbook, crc32 };
