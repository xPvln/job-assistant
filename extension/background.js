'use strict';
// Musaed Chrome extension: receives commands from the Musaed desktop app over a
// local socket (127.0.0.1) and runs fixed page steps in its own tab.
importScripts('pagefns.js');   // defines FNS (generated from the app's source)

const PORTS = [47123, 47124, 47125, 47126];
let ws = null; let workTab = null; let workWin = null; let connecting = false; let attachedTab = null; let pendingFile = null;

async function getToken() { return (await chrome.storage.local.get('token')).token || ''; }
async function setState(s) { await chrome.storage.local.set({ state: s, stateAt: Date.now() }); chrome.action.setBadgeText({ text: s === 'connected' ? 'ON' : '' }); chrome.action.setBadgeBackgroundColor({ color: '#0d7a6f' }); }

async function connect() {
  if (connecting || (ws && ws.readyState === 1)) return;
  const token = await getToken();
  if (!token) { await setState('nopair'); return; }
  connecting = true;
  for (const port of PORTS) {
    try {
      const s = await new Promise((res, rej) => {
        const x = new WebSocket(`ws://127.0.0.1:${port}`);
        const t = setTimeout(() => { try { x.close(); } catch { } rej(new Error('timeout')); }, 2500);
        x.onopen = () => { clearTimeout(t); res(x); };
        x.onerror = () => { clearTimeout(t); rej(new Error('err')); };
      });
      ws = s; break;
    } catch { }
  }
  connecting = false;
  if (!ws || ws.readyState !== 1) { await setState('noapp'); return; }
  ws.onmessage = (e) => onMessage(e.data);
  ws.onclose = async () => { ws = null; await setState('noapp'); };
  ws.send(JSON.stringify({ type: 'hello', token, version: chrome.runtime.getManifest().version, browser: navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] || '' }));
}

async function onMessage(raw) {
  let m; try { m = JSON.parse(raw); } catch { return; }
  if (m.type === 'welcome') {
    // The app ships this extension's files; when the app was updated, reload to pick them up.
    // Loop guard: at most once per app version, and at most once every 10 minutes.
    const av = typeof m.appVersion === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(m.appVersion) ? m.appVersion : '';
    if (av && av !== chrome.runtime.getManifest().version) {
      const { reloadedFor, reloadedAt } = await chrome.storage.local.get(['reloadedFor', 'reloadedAt']);
      if (reloadedFor !== av && !(Date.now() - (reloadedAt || 0) < 600000)) { await chrome.storage.local.set({ reloadedFor: av, reloadedAt: Date.now() }); await setState('updating'); chrome.runtime.reload(); return; }
    }
    return setState('connected');
  }
  if (m.type === 'denied') { await setState('badtoken'); return; }
  if (m.type === 'ping') return;
  if (m.type !== 'call') return;
  let value, error;
  try { value = await handle(m.method, m.params || {}); } catch (e) { error = String(e && e.message || e); }
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'result', id: m.id, value, error }));
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const httpsOnly = (u) => { try { return new URL(u).protocol === 'https:'; } catch { return false; } };
const onLinkedIn = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && x.hostname === 'www.linkedin.com'; } catch { return false; } };
// Only the app's own files: <userData>/photos/(photo|banner)-<12 hex>.jpg or <userData>/cv/cv-<12 hex>.pdf|doc|docx
const appFile = (f) => typeof f === 'string' && f.length < 1024 && !/(^|[\\/])\.\.([\\/]|$)/.test(f) && /^([a-zA-Z]:\\|\/)/.test(f) &&
  /[\\/](photos[\\/](photo|banner)-[0-9a-f]{12}\.jpg|cv[\\/]cv-[0-9a-f]{12}\.(pdf|docx?))$/.test(f);

async function ensureTab(url) {
  if (workTab != null) { try { await chrome.tabs.get(workTab); return workTab; } catch { workTab = null; } }
  const w = await chrome.windows.create({ url: url || 'about:blank', focused: true, width: 1200, height: 850 });
  workWin = w.id; workTab = w.tabs[0].id;
  return workTab;
}
function waitComplete(tabId, ms = 30000) {
  return new Promise((resolve) => {
    const t = setTimeout(done, ms);
    function done() { clearTimeout(t); chrome.tabs.onUpdated.removeListener(fn); resolve(); }
    function fn(id, info) { if (id === tabId && info.status === 'complete') done(); }
    chrome.tabs.onUpdated.addListener(fn);
  });
}

async function handle(method, p) {
  if (method === 'load') {
    if (!httpsOnly(p.url)) throw new Error('https only');
    pendingFile = null;                      // an armed file never carries over to another page
    const tab = await ensureTab();
    // Keep the working window visible: Chrome pauses pages in hidden windows.
    try { const t0 = await chrome.tabs.get(tab); const w = await chrome.windows.get(t0.windowId); if (w.state === 'minimized') await chrome.windows.update(t0.windowId, { state: 'normal' }); } catch { }
    await chrome.tabs.update(tab, { url: p.url });
    await waitComplete(tab);
    await sleep(Math.min(Number(p.wait) || 2500, 15000));
    return true;
  }
  if (method === 'run') {
    const fn = FNS[p.name];
    if (typeof fn !== 'function') throw new Error('unknown step');
    const tab = await ensureTab();
    const t = await chrome.tabs.get(tab);
    if (!httpsOnly(t.url || '')) throw new Error('tab not on https');
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab }, func: fn, args: Array.isArray(p.args) ? p.args : [] });
    return r ? r.result : null;
  }
  if (method === 'input') {
    // Real mouse/keyboard input (same technique Claude uses), limited to these three calls.
    if (!['Input.dispatchMouseEvent', 'Input.insertText', 'Input.dispatchKeyEvent'].includes(p.method)) throw new Error('blocked');
    const tab = await ensureTab();
    const t = await chrome.tabs.get(tab);
    if (!httpsOnly(t.url || '')) throw new Error('tab not on https');
    if (attachedTab !== tab) {
      if (attachedTab != null) { try { await chrome.debugger.detach({ tabId: attachedTab }); } catch { } }
      await chrome.debugger.attach({ tabId: tab }, '1.3'); attachedTab = tab;
      // Let the page keep working even when its window is behind other windows.
      try { await chrome.debugger.sendCommand({ tabId: tab }, 'Emulation.setFocusEmulationEnabled', { enabled: true }); } catch { }
      try { await chrome.debugger.sendCommand({ tabId: tab }, 'Page.enable'); await chrome.debugger.sendCommand({ tabId: tab }, 'Page.setWebLifecycleState', { state: 'active' }); } catch { }
    }
    await chrome.debugger.sendCommand({ tabId: tab }, p.method, p.params || {});
    return true;
  }
  if (method === 'armFile') {
    // The next file dialog on our tab is answered with this local file (the user's
    // own photo/CV, chosen by the app) instead of opening a picker window.
    if (!appFile(p.path)) throw new Error('blocked file');
    const tab = await ensureTab();
    if (!onLinkedIn((await chrome.tabs.get(tab)).url || '')) throw new Error('tab not on linkedin');
    if (attachedTab !== tab) {
      if (attachedTab != null) { try { await chrome.debugger.detach({ tabId: attachedTab }); } catch { } }
      await chrome.debugger.attach({ tabId: tab }, '1.3'); attachedTab = tab;
    }
    await chrome.debugger.sendCommand({ tabId: tab }, 'Page.enable');
    await chrome.debugger.sendCommand({ tabId: tab }, 'Page.setInterceptFileChooserDialog', { enabled: true });
    pendingFile = { tab, path: p.path, at: Date.now() };
    return true;
  }
  if (method === 'openJadarat') {
    // The user signs in here himself; this window is his, the extension never drives it.
    await chrome.windows.create({ url: 'https://jadarat.sa/Jadarat/ExploreJobs', focused: true, width: 1200, height: 850 });
    return true;
  }
  if (method === 'url') { const tab = await ensureTab(); return (await chrome.tabs.get(tab)).url || ''; }
  if (method === 'close') { pendingFile = null; if (attachedTab != null) { try { await chrome.debugger.detach({ tabId: attachedTab }); } catch { } attachedTab = null; } if (workWin != null) { try { await chrome.windows.remove(workWin); } catch { } } workWin = null; workTab = null; return true; }
  throw new Error('unknown method');
}

chrome.runtime.onInstalled.addListener(() => chrome.alarms.create('musaed', { periodInMinutes: 0.5 }));
chrome.runtime.onStartup.addListener(() => chrome.alarms.create('musaed', { periodInMinutes: 0.5 }));
chrome.alarms.onAlarm.addListener(() => connect());
chrome.runtime.onMessage.addListener((msg, _s, reply) => { if (msg === 'reconnect') { if (ws) try { ws.close(); } catch { } ws = null; connect().then(() => reply(true)); return true; } });
chrome.windows.onRemoved.addListener((id) => { if (id === workWin) { workWin = null; workTab = null; attachedTab = null; } });
chrome.debugger.onEvent.addListener(async (src, method, params) => {
  if (method !== 'Page.fileChooserOpened') return;
  const f = pendingFile && src.tabId === pendingFile.tab ? pendingFile : null; if (f) pendingFile = null;
  if (f) try {
    const t = await chrome.tabs.get(src.tabId);
    if (Date.now() - f.at < 60000 && appFile(f.path) && onLinkedIn(t.url || '')) await chrome.debugger.sendCommand({ tabId: src.tabId }, 'DOM.setFileInputFiles', { files: [f.path], backendNodeId: params.backendNodeId });
  } catch { }
  try { await chrome.debugger.sendCommand({ tabId: src.tabId }, 'Page.setInterceptFileChooserDialog', { enabled: false }); } catch { }
});
chrome.debugger.onDetach.addListener((src) => { if (src.tabId === attachedTab) attachedTab = null; });
connect();
