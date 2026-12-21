'use strict';
// Local link between the app and the Musaed Chrome extension.
// - Listens on 127.0.0.1 only (never reachable from the network).
// - Accepts only browser-extension origins, and only after the extension sends
//   the pairing code shown in the app.
// - Sends commands from a fixed list; the extension can only run page steps it
//   already contains (see pagefns.js / tools/build-extension.js).

const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORTS = [47123, 47124, 47125, 47126];
let wss = null; let client = null; let port = 0;
let seq = 0; const pending = new Map();
let getToken = () => '';
let onStatus = () => {};
let info = { version: '', browser: '' };

function safeEqual(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function start({ token, status }) {
  getToken = token; onStatus = status || onStatus;
  const tryPort = (i) => {
    if (i >= PORTS.length) return;
    const s = new WebSocketServer({
      host: '127.0.0.1', port: PORTS[i], maxPayload: 12 * 1024 * 1024,
      verifyClient: ({ origin, req }) => /^(chrome-extension|moz-extension):\/\/[a-z0-9-]+$/i.test(origin || '') && req.socket.remoteAddress === '127.0.0.1'
    });
    s.on('error', () => { try { s.close(); } catch { } tryPort(i + 1); });
    s.on('listening', () => { wss = s; port = PORTS[i]; });
    s.on('connection', (ws) => {
      let authed = false;
      const timer = setTimeout(() => { if (!authed) ws.close(); }, 5000);
      ws.on('message', (raw) => {
        let m; try { m = JSON.parse(String(raw)); } catch { return; }
        if (!authed) {
          if (m && m.type === 'hello' && getToken() && safeEqual(m.token, getToken())) {
            authed = true; clearTimeout(timer);
            if (client && client !== ws) try { client.close(); } catch { }
            client = ws; info = { version: String(m.version || '').slice(0, 20), browser: String(m.browser || '').slice(0, 40) };
            ws.send(JSON.stringify({ type: 'welcome', appVersion: require('../../package.json').version }));
            onStatus(true);
          } else { ws.send(JSON.stringify({ type: 'denied' })); ws.close(); }
          return;
        }
        if (m && m.type === 'result' && pending.has(m.id)) {
          const p = pending.get(m.id); pending.delete(m.id); clearTimeout(p.t);
          m.error ? p.reject(new Error(String(m.error).slice(0, 300))) : p.resolve(m.value);
        }
      });
      ws.on('close', () => { clearTimeout(timer); if (client === ws) { client = null; onStatus(false); for (const [id, p] of pending) { p.reject(new Error('انقطع الاتصال بكروم')); pending.delete(id); } } });
      const ping = setInterval(() => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'ping' })); else clearInterval(ping); }, 20000);
    });
  };
  tryPort(0);
}

function connected() { return !!client && client.readyState === 1; }

function call(method, params, timeout = 60000) {
  if (!connected()) return Promise.reject(new Error('إضافة كروم مو متصلة'));
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { pending.delete(id); reject(new Error('كروم ما رد')); }, timeout);
    pending.set(id, { resolve, reject, t });
    client.send(JSON.stringify({ type: 'call', id, method, params }));
  });
}

function status() { return { connected: connected(), port, ...info }; }
function newToken() { return crypto.randomBytes(12).toString('base64url'); }
function disconnect() { if (client) try { client.close(); } catch { } }

module.exports = { start, call, connected, status, newToken, disconnect, PORTS };
