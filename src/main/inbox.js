'use strict';
// Reads replies to the user's applications straight from their own Gmail over
// IMAP (imap.gmail.com:993, TLS, certificate verified) with a Google "App
// Password". Nothing is sent anywhere else. The password is never logged.

const { ImapFlow } = require('imapflow');
const MailComposer = require('nodemailer/lib/mail-composer');
const { norm } = require('./filters');

const HOST = 'imap.gmail.com';
const TIMEOUT = 30000;
const MAX_MESSAGES = 300;          // newest N messages in the window
const MAX_TEXT = 4000;
const MAX_BODY_BYTES = 256 * 1024;

const FREE_DOMAINS = new Set(['gmail.com', 'googlemail.com', 'hotmail.com', 'outlook.com', 'live.com', 'msn.com',
  'yahoo.com', 'ymail.com', 'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com', 'outlook.sa', 'hotmail.sa']);

const oneLine = (v, max = 200) => String(v || '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim().slice(0, max);
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
function safeTo(to) {
  const t = String(to || '').trim();
  if (!EMAIL_RE.test(t) || t.length > 254) throw new Error('عنوان إيميل غير صالح');
  return t;
}
const addr = s => String(s || '').trim().toLowerCase().replace(/^.*<([^>]+)>.*$/, '$1');
const domainOf = a => { const i = a.lastIndexOf('@'); return i > 0 ? a.slice(i + 1) : ''; };
// Message-IDs compared without angle brackets / case.
const ids = s => (String(s || '').match(/<[^<>\s]+>|[^\s<>,]+@[^\s<>,]+/g) || []).map(x => x.replace(/[<>]/g, '').toLowerCase());

function client(mail) {
  if (!mail || !EMAIL_RE.test(String(mail.user || ''))) throw new Error('إيميل Gmail غير صالح');
  return new ImapFlow({
    host: HOST, port: 993, secure: true,
    auth: { user: String(mail.user), pass: String(mail.pass || '').replace(/\s+/g, '') },
    tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true, servername: HOST },
    logger: false, emitLogs: false,
    disableAutoIdle: true,
    connectionTimeout: TIMEOUT, greetingTimeout: 15000, socketTimeout: TIMEOUT
  });
}

// ---- pure helpers (unit-tested) -------------------------------------------

const JOB_WORDS = ['مقابلة', 'مقابله', 'وظيفة', 'وظيفه', 'وظيفي', 'سيرتك', 'السيرة الذاتية', 'طلبك', 'التقديم', 'عرض',
  'interview', 'application', 'applied', 'position', 'vacancy', 'job', 'cv', 'resume', 'offer', 'candidate', 'hiring', 'recruit'];

function isJobRelated(subject, text) {
  const t = ' ' + norm(`${subject || ''} ${text || ''}`).replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ';
  return JOB_WORDS.map(norm).some(w => t.includes(' ' + w + ' ') || (w.length > 4 && /[\u0600-\u06ff]/.test(w) && t.includes(w)));
}

const RULES = [
  ['offer', ['عرض وظيفي', 'عرض عمل', 'خطاب العرض', 'offer letter', 'job offer', 'pleased to offer', 'happy to offer', 'employment offer']],
  ['rejection', ['نعتذر', 'نأسف', 'للأسف', 'لم يتم اختيار', 'لم يتم قبول', 'لا يتناسب', 'لا تتناسب', 'تم شغل', 'unfortunately', 'regret', 'not been selected',
    'not selected', 'not to proceed', 'not moving forward', 'move forward with other', 'other candidates', 'position has been filled', 'will not be progressing']],
  ['interview', ['مقابلة', 'مقابله', 'موعد', 'اتصال هاتفي', 'interview', 'schedule a call', 'schedule a meeting', 'availability', 'available for a call',
    'phone screen', 'meet with', 'teams meeting', 'zoom', 'google meet', 'calendly']]
];

// 'interview' | 'rejection' | 'offer' | 'info'
function classify(text, subject) {
  const t = norm(`${subject || ''}\n${text || ''}`);
  for (const [kind, words] of RULES) if (words.map(norm).some(w => t.includes(w))) return kind;
  return 'info';
}

// msg: { from, subject, inReplyTo, references }  jobs: { id: job }
// Returns the matching job id or null. Strongest evidence wins.
function matchJob(msg, jobs) {
  const list = Object.values(jobs || {}).filter(j => j && j.id != null);
  const refs = new Set([...ids(msg.inReplyTo), ...ids(msg.references)]);
  if (refs.size) {
    const j = list.find(j => j.messageId && ids(j.messageId).some(id => refs.has(id)));
    if (j) return j.id;
  }
  const from = addr(msg.from);
  if (from) {
    const j = list.find(j => j.email && addr(j.email) === from);
    if (j) return j.id;
    const d = domainOf(from);
    if (d && !FREE_DOMAINS.has(d)) {
      const k = list.find(j => j.email && domainOf(addr(j.email)) === d);
      if (k) return k.id;
    }
  }
  const subj = norm(msg.subject);
  if (subj) {
    const j = list.find(j => j.subject && norm(j.subject).length >= 6 && subj.includes(norm(j.subject)));
    if (j) return j.id;
  }
  return null;
}

function htmlToText(html) {
  return String(html || '')
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}
const cleanText = s => String(s || '').replace(/\r/g, '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_TEXT);

// Find the best text part number in an IMAP BODYSTRUCTURE.
function findTextPart(node) {
  let plain = null, html = null;
  (function walk(n) {
    if (!n) return;
    if (Array.isArray(n.childNodes) && n.childNodes.length) { n.childNodes.forEach(walk); return; }
    const type = String(n.type || '').toLowerCase();
    if (String(n.disposition || '').toLowerCase() === 'attachment') return;
    if (type === 'text/plain' && !plain) plain = n.part || '1';
    else if (type === 'text/html' && !html) html = n.part || '1';
  })(node);
  return plain ? { part: plain, html: false } : html ? { part: html, html: true } : null;
}

async function readStream(stream, max) {
  const chunks = []; let n = 0;
  for await (const c of stream) { n += c.length; if (n > max) { chunks.push(c.subarray(0, c.length - (n - max))); stream.destroy?.(); break; } chunks.push(c); }
  return Buffer.concat(chunks).toString('utf8');
}

function parseHeaders(buf) {
  const raw = Buffer.isBuffer(buf) ? buf.toString('utf8') : String(buf || '');
  const unfolded = raw.replace(/\r?\n[ \t]+/g, ' ');
  const get = name => { const m = unfolded.match(new RegExp('^' + name + ':\\s*(.*)$', 'im')); return m ? m[1] : ''; };
  return { inReplyTo: get('in-reply-to'), references: get('references') };
}

// ---- IMAP operations -------------------------------------------------------

async function checkReplies({ mail, jobs, sinceISO, log } = {}) {
  const say = typeof log === 'function' ? log : () => {};
  let since = sinceISO ? new Date(sinceISO) : new Date(Date.now() - 14 * 864e5);
  if (isNaN(since)) since = new Date(Date.now() - 14 * 864e5);
  const me = addr(mail && mail.user);
  const c = client(mail);
  const out = [];
  try {
    await c.connect();
    const lock = await c.getMailboxLock('INBOX');
    try {
      let uids = (await c.search({ since }, { uid: true })) || [];
      uids = uids.sort((a, b) => a - b).slice(-MAX_MESSAGES);
      say(`فحص ${uids.length} رسالة في الوارد`);
      if (!uids.length) return out;
      const metas = [];
      for await (const m of c.fetch(uids, { uid: true, envelope: true, bodyStructure: true, headers: ['in-reply-to', 'references'] }, { uid: true })) {
        const env = m.envelope || {};
        const f = (env.from && env.from[0]) || {};
        const h = parseHeaders(m.headers);
        metas.push({
          uid: m.uid, messageId: oneLine(env.messageId, 300), from: addr(f.address), fromName: oneLine(f.name, 120),
          subject: oneLine(env.subject, 300), date: env.date ? new Date(env.date).toISOString() : null,
          inReplyTo: env.inReplyTo || h.inReplyTo, references: h.references, text: findTextPart(m.bodyStructure)
        });
      }
      for (const m of metas) {
        if (!m.from || m.from === me) continue;
        let text = '';
        if (m.text) {
          try {
            const d = await c.download(String(m.uid), m.text.part, { uid: true, maxBytes: MAX_BODY_BYTES });
            if (d && d.content) text = await readStream(d.content, MAX_BODY_BYTES);
            if (m.text.html) text = htmlToText(text);
          } catch { text = ''; }
        }
        text = cleanText(text);
        const jobId = matchJob(m, jobs);
        if (jobId == null && !isJobRelated(m.subject, text)) continue;
        out.push({ uid: m.uid, messageId: m.messageId, from: m.from, fromName: m.fromName, subject: m.subject, date: m.date,
          text, jobId, kind: classify(text, m.subject) });
      }
      say(`لقيت ${out.length} رد له علاقة بالتقديمات`);
    } finally { lock.release(); }
  } finally {
    try { await c.logout(); } catch { c.close(); }
  }
  return out;
}

async function saveDraft({ mail, to, subject, text, inReplyTo } = {}) {
  const msg = {
    from: { name: '', address: String(mail && mail.user || '') },
    to: safeTo(to),
    subject: oneLine(subject, 300),
    text: String(text || '').slice(0, 20000),
    disableUrlAccess: true, disableFileAccess: true
  };
  const ref = oneLine(inReplyTo, 300);
  if (ref) { msg.inReplyTo = ref; msg.references = ref; }
  const raw = await new MailComposer(msg).compile().build();
  const c = client(mail);
  try {
    await c.connect();
    const boxes = await c.list();
    const box = boxes.find(b => b.specialUse === '\\Drafts');
    const path = box ? box.path : '[Gmail]/Drafts';
    await c.append(path, raw, ['\\Draft', '\\Seen']);
    return true;
  } finally {
    try { await c.logout(); } catch { c.close(); }
  }
}

module.exports = { checkReplies, classify, saveDraft, matchJob, isJobRelated, findTextPart, htmlToText };
