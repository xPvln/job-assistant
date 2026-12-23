'use strict';
// Keeps the app up to date from its own GitHub releases page. Nothing about the
// user is sent: it only reads the public "latest release" files.
// Windows / Linux AppImage: downloads the new version (checked by SHA-512) and
// installs it when the user presses the button or closes the app.
// Mac: automatic install needs a paid Apple signature, so we only tell the user.
const { app, net } = require('electron');

const REPO = 'xPvln/job-assistant';
const PAGE = `https://github.com/${REPO}/releases/latest`;
const EVERY = 6 * 3600 * 1000;
let state = { status: 'idle', version: '' };   // idle | downloading | ready | manual
let cb = () => {};
let au = null;

const num = (v) => String(v || '').replace(/^v/, '').split('-')[0].split('.').map(n => parseInt(n, 10) || 0);
function newer(a, b) { const x = num(a), y = num(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; }
function set(status, version) { if (state.status === status && state.version === version) return; state = { status, version }; cb(state); }
const canInstall = () => process.platform === 'win32' || (process.platform === 'linux' && !!process.env.APPIMAGE);

async function checkManual() {
  const r = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { accept: 'application/vnd.github+json' }, credentials: 'omit' });
  if (!r.ok) return;
  const j = await r.json(); const v = String(j.tag_name || '').replace(/^v/, '');
  const files = (j.assets || []).map(a => String(a.name));
  if (/^\d+\.\d+\.\d+$/.test(v) && newer(v, app.getVersion()) && files.some(f => f.endsWith('.dmg'))) set('manual', v);
}

async function check() {
  if (!app.isPackaged || state.status === 'ready') return;
  try { if (au) await au.checkForUpdates(); else await checkManual(); } catch { /* offline, or the release is still being built */ }
}

function start(onChange) {
  cb = onChange || cb;
  if (!app.isPackaged) return;
  if (canInstall()) {
    au = require('electron-updater').autoUpdater;
    au.logger = null; au.autoDownload = true; au.autoInstallOnAppQuit = true; au.allowDowngrade = false; au.allowPrerelease = false;
    au.on('update-available', i => set('downloading', i.version));
    au.on('update-downloaded', i => set('ready', i.version));
    au.on('error', () => { if (state.status === 'downloading') set('idle', ''); });
  }
  setTimeout(check, 8000); setInterval(check, EVERY).unref?.();
}

function install() { if (!au || state.status !== 'ready') return false; setImmediate(() => au.quitAndInstall(true, true)); return true; }

module.exports = { start, check, install, newer, PAGE, get: () => state };
