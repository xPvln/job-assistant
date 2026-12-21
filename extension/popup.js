'use strict';
const L = { connected: ['✓ متصل بالبرنامج', 'ok'], noapp: ['البرنامج مو مفتوح', 'bad'], nopair: ['الصق رمز الربط', 'bad'], badtoken: ['الرمز غلط، انسخه من جديد', 'bad'], updating: ['يتحدّث…', ''] };
async function show() { const { state } = await chrome.storage.local.get('state'); const [t, c] = L[state] || ['…', '']; const el = document.getElementById('st'); el.textContent = t; el.className = 'st ' + c; }
document.getElementById('save').onclick = async () => {
  const v = document.getElementById('tok').value.trim();
  if (!/^[A-Za-z0-9_-]{10,64}$/.test(v)) { document.getElementById('st').textContent = 'الرمز غير صحيح'; return; }
  await chrome.storage.local.set({ token: v });
  document.getElementById('tok').value = '';
  await chrome.runtime.sendMessage('reconnect');
  setTimeout(show, 1500);
};
show(); setInterval(show, 2000); chrome.storage.onChanged.addListener(show);
