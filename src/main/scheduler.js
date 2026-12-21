'use strict';
const store = require('./store');

let timer = null;

function slotPassed(schedule, now = new Date()) {
  if (!schedule.days.includes(now.getDay())) return false;
  const [h, m] = String(schedule.time || '08:00').split(':').map(Number);
  return now.getHours() * 60 + now.getMinutes() >= h * 60 + m;
}

function nextRun(schedule, from = new Date()) {
  if (!schedule.days.length) return null;
  const [h, m] = String(schedule.time || '08:00').split(':').map(Number);
  for (let d = 0; d < 8; d++) {
    const t = new Date(from); t.setDate(t.getDate() + d); t.setHours(h, m, 0, 0);
    if (schedule.days.includes(t.getDay()) && t > from) return t;
  }
  return null;
}

// Checks every minute. If today's slot passed and we haven't run today, run.
// This also covers "computer was off at 8:00": we run as soon as the app opens.
function start(runFn) {
  stop();
  const tick = () => {
    const s = store.get();
    if (!s.onboarded) return;
    const today = new Date().toLocaleDateString('en-CA');
    if (s.lastRunDate !== today && slotPassed(s.schedule)) runFn('schedule');
  };
  setTimeout(tick, 20 * 1000);
  timer = setInterval(tick, 60 * 1000);
}
function stop() { if (timer) clearInterval(timer); timer = null; }

module.exports = { start, stop, nextRun, slotPassed };
