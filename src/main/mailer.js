'use strict';
// Sends applications straight from the user's own Gmail through SMTP with a
// Google "App Password". The password never leaves the device except to
// smtp.gmail.com over TLS.

const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');

function transport(mail) {
  return nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true,
    auth: { user: mail.user, pass: String(mail.pass || '').replace(/\s+/g, '') },
    tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true, servername: 'smtp.gmail.com' },
    requireTLS: true,
    disableUrlAccess: true,          // attachments are never fetched from URLs
    logger: false, debug: false,     // never log SMTP traffic (contains auth)
    connectionTimeout: 20000, greetingTimeout: 15000, socketTimeout: 60000
  });
}

function fill(tpl, vars) {
  return String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? (vars[k] ?? '') : ''));
}
// Header values come partly from scraped ads: strip CR/LF/control chars.
const oneLine = (v, max = 200) => String(v || '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim().slice(0, max);
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
function safeTo(to) {
  const t = String(to || '').trim();
  if (!EMAIL_RE.test(t) || t.length > 254) throw new Error('عنوان إيميل غير صالح');
  return t;
}

async function verify(mail) {
  await transport(mail).verify();
  return true;
}

async function sendApplication({ mail, profile, cvPath, to, title, subject, inReplyTo, body }) {
  const vars = { title, name: profile.fullName, phone: profile.phone, email: profile.email, date: new Date().toLocaleDateString('ar-SA') };
  const msg = {
    from: { name: oneLine(profile.fullName || mail.user, 120), address: mail.user },
    to: safeTo(to),
    subject: oneLine(subject || fill(profile.subjectTemplate, vars)),
    text: body ? String(body).slice(0, 5000) : fill(profile.bodyTemplate, vars)
  };
  if (cvPath && fs.existsSync(cvPath)) {
    msg.attachments = [{ filename: oneLine(profile.cvName || path.basename(cvPath), 120).replace(/[\\/]/g, '_'), content: fs.readFileSync(cvPath) }];
  }
  const ref = oneLine(inReplyTo, 300);
  if (ref) { msg.inReplyTo = ref; msg.references = ref; }
  const info = await transport(mail).sendMail(msg);
  return { messageId: info.messageId };
}

async function sendFollowup({ mail, profile, job }) {
  const vars = { title: job.title, name: profile.fullName, phone: profile.phone, email: profile.email, date: new Date(job.appliedAt).toLocaleDateString('ar-SA') };
  const info = await transport(mail).sendMail({
    from: { name: oneLine(profile.fullName || mail.user, 120), address: mail.user },
    to: safeTo(job.email),
    subject: oneLine('Re: ' + (job.subject || job.title)),
    text: fill(profile.followupTemplate, vars),
    inReplyTo: job.messageId, references: job.messageId
  });
  return { messageId: info.messageId };
}

module.exports = { verify, sendApplication, sendFollowup, fill };
