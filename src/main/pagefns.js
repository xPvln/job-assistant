'use strict';
// Every function that ever runs inside a web page, by name. The Electron
// driver runs them directly; tools/build-extension.js copies the very same
// functions into the Chrome extension, so the extension can only run this
// fixed list (no code is ever sent to it).

// Puts the user's CV (sent as bytes) into a file input. Extension only.
function setFileFromBytes(selector, b64, name, mime) {
  const input = document.querySelector(selector);
  if (!input || input.type !== 'file') return false;
  const bin = atob(b64); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const dt = new DataTransfer();
  dt.items.add(new File([bytes], name, { type: mime }));
  input.files = dt.files;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}
// Where an element is on screen (scrolls it into view first if needed).
function rectOf(sel) {
  const e = document.querySelector(sel); if (!e) return null;
  let r = e.getBoundingClientRect();
  if (r.top < 60 || r.bottom > innerHeight - 40 || r.left < 0 || r.right > innerWidth) { e.scrollIntoView({ block: 'center', inline: 'center' }); r = e.getBoundingClientRect(); }
  if (!r.width || !r.height) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
}
// Selects the current text of a box so the next typed text replaces it.
function selectAllIn(sel) {
  const e = document.querySelector(sel); if (!e) return false;
  e.focus();
  if (typeof e.select === 'function' && /^(INPUT|TEXTAREA)$/.test(e.tagName)) { e.select(); return true; }
  if (e.isContentEditable) { const r = document.createRange(); r.selectNodeContents(e); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return true; }
  return false;
}
function pageInfo() {
  const t = (document.body?.innerText || '').slice(0, 5000);
  const challenge = /\/(checkpoint|authwall)\//.test(location.pathname) ||
    /(unusual activity|نشاط غير معتاد|نشاط غير عادي|security verification|let's do a quick security check|تحقق أمني|your account has been restricted|تم تقييد حسابك)/i.test(t) ||
    !!document.querySelector('iframe[src*="captcha"], #captcha-internal');
  return { url: location.href, title: document.title, challenge };
}

let cache = null;
function all() {
  if (!cache) {
    cache = {
      ...require('./formfill').PAGE,
      ...require('./sources/linkedin').PAGE,
      ...require('./sources/external').PAGE,
      ...require('./sources/jadarat').PAGE,
      ...require('./sources/liprofile').PAGE,
      setFileFromBytes, pageInfo, rectOf, selectAllIn
    };
  }
  return cache;
}
module.exports = { all, setFileFromBytes, pageInfo, rectOf, selectAllIn };
