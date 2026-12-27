'use strict';
// A "driver" is where page steps run: a hidden app window (Electron) or the
// user's own Chrome through the Musaed extension. Same interface for both.
//
// Clicks and typing are real input events (like a person using the mouse and
// keyboard), with a curved mouse path, small random offsets and human typing
// speed. This is the same technique Claude uses in Chrome.

const fs = require('fs');
const path = require('path');
const B = require('./browser');

const rand = (a, b) => a + Math.random() * (b - a);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const ease = (t) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

// Adds human-like click / type / scroll on top of low-level input.
function humanize(base) {
  let mx = rand(200, 600), my = rand(150, 400);
  async function moveTo(x, y) {
    const steps = Math.round(rand(9, 18));
    const cx = (mx + x) / 2 + rand(-60, 60), cy = (my + y) / 2 + rand(-40, 40);   // slight curve
    for (let i = 1; i <= steps; i++) {
      const t = ease(i / steps);
      const px = (1 - t) * (1 - t) * mx + 2 * (1 - t) * t * cx + t * t * x;
      const py = (1 - t) * (1 - t) * my + 2 * (1 - t) * t * cy + t * t * y;
      await base.mouse('move', px, py);
      await sleep(rand(7, 22));
    }
    mx = x; my = y;
  }
  async function click(sel) {
    let r = await base.run('rectOf', sel);
    if (!r) return false;
    await sleep(rand(250, 650));
    r = (await base.run('rectOf', sel)) || r;           // after scroll-into-view
    const x = r.x + rand(-0.25, 0.25) * Math.min(r.w, 200);
    const y = r.y + rand(-0.2, 0.2) * Math.min(r.h, 60);
    await moveTo(x, y);
    await sleep(rand(60, 180));
    await base.mouse('down', x, y);
    await sleep(rand(55, 140));
    await base.mouse('up', x, y);
    return true;
  }
  async function type(sel, text, { clear = true } = {}) {
    if (!(await click(sel))) return false;
    await sleep(rand(200, 500));
    if (clear) await base.run('selectAllIn', sel);
    for (const ch of String(text)) {
      await base.text(ch);
      let w = rand(45, 165);
      if (ch === ' ' && Math.random() < 0.15) w += rand(150, 450);   // small thinking pauses
      if (Math.random() < 0.03) w += rand(400, 1100);
      await sleep(w);
    }
    return true;
  }
  async function scroll(px) {
    const steps = Math.max(2, Math.round(Math.abs(px) / 120));
    for (let i = 0; i < steps; i++) { await base.mouse('wheel', mx, my, Math.sign(px) * rand(90, 140)); await sleep(rand(40, 120)); }
    return true;
  }
  return { ...base, click, type, scroll };
}

function electron(win, cvName) {
  const PF = () => require('./pagefns').all();
  const wc = win.webContents;
  return humanize({
    kind: 'electron',
    load: (url, wait) => B.load(win, url, wait),
    run: (name, ...args) => { const f = PF()[name]; if (!f) throw new Error('unknown step ' + name); return B.run(win, f, ...args); },
    url: async () => wc.getURL(),
    setFile: async (sel, p) => {                                // the company sees the CV's real name, not the app's file name
      if (!B.isAppCv(p)) return false; const ext = path.extname(p).toLowerCase();
      const ok = await B.run(win, PF().setFileFromBytes, String(sel).slice(0, 200), fs.readFileSync(p).toString('base64'), String(cvName || ('CV' + ext)).replace(/[\\/:*?"<>|]/g, '_').slice(0, 120), MIME[ext] || 'application/octet-stream').catch(() => false);
      return ok || B.setFileInput(win, sel, p);
    },
    mouse: async (kind, x, y, dy) => {
      x = Math.round(x); y = Math.round(y);
      if (kind === 'move') wc.sendInputEvent({ type: 'mouseMove', x, y });
      else if (kind === 'down') wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      else if (kind === 'up') wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
      else if (kind === 'wheel') wc.sendInputEvent({ type: 'mouseWheel', x, y, deltaX: 0, deltaY: -dy, canScroll: true });
    },
    text: async (ch) => wc.sendInputEvent({ type: 'char', keyCode: ch }),
    close: async () => { if (!win.isDestroyed()) win.destroy(); }
  });
}

const MIME = { '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.doc': 'application/msword' };

function chrome(bridge, cvName) {
  const input = (method, params) => bridge.call('input', { method, params }, 15000);
  return humanize({
    kind: 'chrome',
    load: (url, wait = 2500) => { if (!B.isSafeSiteUrl(url)) throw new Error('blocked url'); return bridge.call('load', { url, wait }, 90000); },
    run: (name, ...args) => bridge.call('run', { name, args }, 120000).catch(e => { if (/unknown step/.test(e.message)) throw new Error('إضافة كروم قديمة: افتح صفحة الإضافات في كروم واضغط 🔄 على «مساعد التوظيف»'); throw e; }),
    url: () => bridge.call('url', {}, 15000),
    setFile: async (sel, p) => {
      if (!B.isAppCv(p)) return false;                      // only ever the user's own CV
      const ext = path.extname(p).toLowerCase();
      const b64 = fs.readFileSync(p).toString('base64');
      const name = String(cvName || ('CV' + ext)).replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
      return bridge.call('run', { name: 'setFileFromBytes', args: [String(sel).slice(0, 200), b64, name, MIME[ext] || 'application/octet-stream'] }, 60000);
    },
    mouse: (kind, x, y, dy) => {
      const base = { x: Math.round(x), y: Math.round(y) };
      if (kind === 'move') return input('Input.dispatchMouseEvent', { type: 'mouseMoved', ...base });
      if (kind === 'down') return input('Input.dispatchMouseEvent', { type: 'mousePressed', ...base, button: 'left', clickCount: 1 });
      if (kind === 'up') return input('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base, button: 'left', clickCount: 1 });
      if (kind === 'wheel') return input('Input.dispatchMouseEvent', { type: 'mouseWheel', ...base, deltaX: 0, deltaY: dy });
    },
    text: (ch) => input('Input.insertText', { text: ch }),
    chooseFile: (p) => { if (!B.isAppImage(p) && !B.isAppCv(p)) throw new Error('blocked file'); return bridge.call('armFile', { path: p }, 15000); },
    close: () => bridge.call('close', {}, 10000).catch(() => {})
  });
}

module.exports = { electron, chrome, humanize };
