'use strict';
// Hidden / visible windows used to read job sites inside the user's own
// session. These windows load third-party pages, so they get NO preload,
// NO node access, a sandbox, and a separate persistent partition.

const { app, BrowserWindow, session } = require('electron');

// Site windows may only ever show https pages (plus about:blank while loading).
const isSafeSiteUrl = (u) => { try { const x = new URL(u); return x.protocol === 'https:' || u === 'about:blank'; } catch { return false; } };

const PARTITION = 'persist:sites';

const hardenedSet = new Set();
function sitesSession(partition = PARTITION) {
  const ses = session.fromPartition(partition);
  if (!hardenedSet.has(partition)) {
    hardenedSet.add(partition);
    // Deny camera/mic/location/notifications etc. to every site.
    ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    ses.setPermissionCheckHandler(() => false);
    // Never let a site download files silently.
    ses.on('will-download', (e) => e.preventDefault());
    // No HID / serial / USB / Bluetooth device access for any site.
    ses.setDevicePermissionHandler(() => false);
    try { ses.setBluetoothPairingHandler && ses.setBluetoothPairingHandler((_d, cb) => cb({ confirmed: false })); } catch {}
    ses.on('select-hid-device', (e, _d, cb) => { e.preventDefault(); cb(''); });
    ses.on('select-serial-port', (e, _d, _wc, cb) => { e.preventDefault(); cb(''); });
    ses.on('select-usb-device', (e, _d, cb) => { e.preventDefault(); cb(); });
  }
  return ses;
}

function makeWindow({ show = false, title = '', partition = PARTITION } = {}) {
  const win = new BrowserWindow({
    show, width: 1100, height: 800, title,
    autoHideMenuBar: true,
    webPreferences: {
      partition,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      spellcheck: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      navigateOnDragDrop: false,
      safeDialogs: true,
      devTools: !app.isPackaged,
      backgroundThrottling: false
    }
  });
  sitesSession(partition);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url) && isSafeSiteUrl(url)) win.loadURL(url).catch(() => {});   // keep popups in the same window
    return { action: 'deny' };
  });
  // Never leave https (no file:, data:, javascript:, custom app protocols, plain http).
  const guard = (e, url) => { if (!isSafeSiteUrl(url)) e.preventDefault(); };
  win.webContents.on('will-navigate', guard);
  win.webContents.on('will-redirect', guard);
  win.webContents.on('will-frame-navigate', (e) => { if (!isSafeSiteUrl(e.url) && !/^(about|data|blob):/i.test(e.url)) e.preventDefault(); });
  win.webContents.setAudioMuted(true);
  return win;
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function load(win, url, waitMs = 2500) {
  if (!isSafeSiteUrl(url)) throw new Error('blocked non-https url');
  try { await win.loadURL(url); } catch { /* sites often abort sub-loads; ignore */ }
  await sleep(waitMs);
}

// Run a self-contained function in the page and return its JSON result.
async function run(win, fn, ...args) {
  const code = `(${fn.toString()})(...${JSON.stringify(args)})`;
  return win.webContents.executeJavaScript(code, true);
}

// Put a local file (the user's CV) into a page's <input type=file>, the only
// file the app ever hands to a site. Uses the DevTools protocol, scoped to this window.
const path = require('path');
function isAppCv(filePath) {
  try {
    const dir = path.resolve(require('./store').cvDir());
    const f = path.resolve(String(filePath || ''));
    return path.dirname(f) === dir && /^cv-[0-9a-f]{12}\.(pdf|docx?)$/.test(path.basename(f)) && require('fs').statSync(f).isFile();
  } catch { return false; }
}
// Profile photo / cover image the user prepared in the app.
function isAppImage(filePath) {
  try {
    const dir = path.resolve(path.join(app.getPath('userData'), 'photos'));
    const f = path.resolve(String(filePath || ''));
    return path.dirname(f) === dir && /^(photo|banner)-[0-9a-f]{12}\.jpg$/.test(path.basename(f)) && require('fs').statSync(f).isFile();
  } catch { return false; }
}
async function setFileInput(win, selector, filePath) {
  if (!isAppCv(filePath) || typeof selector !== 'string' || selector.length > 300) return false;
  const dbg = win.webContents.debugger;
  let attached = false;
  try {
    if (!dbg.isAttached()) { dbg.attach('1.3'); attached = true; }
    const { root } = await dbg.sendCommand('DOM.getDocument', { depth: -1, pierce: true });
    const { nodeId } = await dbg.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector });
    if (!nodeId) return false;
    await dbg.sendCommand('DOM.setFileInputFiles', { nodeId, files: [filePath] });
    return true;
  } catch { return false; } finally { if (attached) try { dbg.detach(); } catch { } }
}

module.exports = { makeWindow, load, run, sleep, sitesSession, PARTITION, isSafeSiteUrl, setFileInput, isAppCv, isAppImage };
