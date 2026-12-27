'use strict';
// Optional AI helper. The app NEVER depends on it: every caller has a rule-based
// fallback, so if a key expires, hits its free quota or the service changes,
// applying keeps working with templates.
//
// Free providers (each user brings their own free key). All speak the
// OpenAI-compatible chat API. We try them in order and skip one for an hour
// after it fails.

const { net } = require('electron');

const PROVIDERS = {
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: 'gemini-2.5-flash', name: 'Google Gemini' },
  groq: { url: 'https://api.groq.com/openai/v1/chat/completions', model: 'llama-3.3-70b-versatile', name: 'Groq' },
  openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', model: 'meta-llama/llama-3.3-70b-instruct:free', name: 'OpenRouter' }
};
const ORDER = ['gemini', 'groq', 'openrouter'];
const cooldown = {};   // provider -> timestamp until which it is skipped
let lastError = '';

function available(keys) { return ORDER.filter(p => keys && typeof keys[p] === 'string' && /^[\x21-\x7e]{11,200}$/.test(keys[p].trim())); }
function enabled(keys) { return available(keys).length > 0; }

async function callOne(p, key, messages, { maxTokens = 600, json = false } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 45000);
  try {
    const body = { model: PROVIDERS[p].model, messages, temperature: 0.4, max_tokens: maxTokens };
    if (json) body.response_format = { type: 'json_object' };
    const r = await net.fetch(PROVIDERS[p].url, {
      method: 'POST', signal: ctrl.signal, redirect: 'error', credentials: 'omit',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key.trim() },
      body: JSON.stringify(body)
    });
    if (!r.ok) throw new Error(PROVIDERS[p].name + ' HTTP ' + r.status);
    const j = await r.json();
    const text = j?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) throw new Error(PROVIDERS[p].name + ': empty answer');
    return text.trim();
  } finally { clearTimeout(t); }
}

// Returns the model's text, or null when no provider is usable (caller falls back).
async function chat(keys, system, user, opts = {}) {
  for (const p of available(keys)) {
    if (cooldown[p] && cooldown[p] > Date.now()) continue;
    try { return await callOne(p, keys[p], [{ role: 'system', content: system }, { role: 'user', content: String(user).slice(0, 12000) }], opts); }
    catch (e) { lastError = e.message; cooldown[p] = Date.now() + 60 * 60 * 1000; }
  }
  return null;
}

async function chatJSON(keys, system, user, opts = {}) {
  const t = await chat(keys, system + '\nReply with JSON only.', user, { ...opts, json: true });
  if (!t) return null;
  try { return JSON.parse(t.replace(/^```(?:json)?|```$/g, '').trim()); } catch { return null; }
}

async function test(keys) {
  const out = {};
  for (const p of available(keys)) {
    try { await callOne(p, keys[p], [{ role: 'user', content: 'Reply with: ok' }], { maxTokens: 5 }); out[p] = 'ok'; delete cooldown[p]; }
    catch (e) { out[p] = e.message; }
  }
  return out;
}

// ---------- task helpers (all return null when AI is unavailable) ----------
const who = (p) => `Candidate: ${p.fullName}. Target roles: ${(p.titles || []).join(', ')}. Cities: ${(p.cities || []).join(', ')}. ` +
  `Years of experience: ${p.yearsExp || 'n/a'}. Background: ${(p.about || '').slice(0, 1500)}` +
  (p.story ? `\nWhat the candidate told us (facts, use only these):\n${p.story.slice(0, 5000)}` : '');

// Answer one application-form question. options = [] for free text.
async function answerQuestion(keys, profile, q, options = [], kind = 'text') {
  const sys = 'You fill job application forms truthfully for the candidate. Never invent certificates or degrees the background does not mention. ' +
    'Never state a salary number unless the background gives one; for salary questions answer "Negotiable" if text is allowed. ' +
    'For yes/no about willingness, availability or work authorization answer Yes unless the candidate said otherwise. ' +
    'If the candidate has no experience in what is asked, say so (No / 0). Never name a current salary. Keep answers short.';
  const u = `${who(profile)}\nQuestion: ${q}\n` + (options.length ? `Choose exactly one of these options and reply with it verbatim: ${JSON.stringify(options)}` :
    kind === 'number' ? 'Reply with a single whole number only.' : 'Reply with a short answer (max 2 sentences).');
  const a = await chat(keys, sys, u, { maxTokens: 120 });
  if (!a) return null;
  if (options.length) return options.find(o => o.toLowerCase() === a.toLowerCase().replace(/^"|"$/g, '')) || options.find(o => a.toLowerCase().includes(o.toLowerCase())) || null;
  if (kind === 'number') { const m = a.match(/\d+/); return m ? m[0] : null; }
  return a.slice(0, 1000);
}

async function coverNote(keys, profile, job, lang = 'auto') {
  const sys = 'Write a short, warm, professional job application message (60-110 words) for the candidate. No placeholders, no salary, no invented facts. ' +
    'Use the language of the job ad (Arabic or English) unless told otherwise.';
  return chat(keys, sys, `${who(profile)}\nPhone: ${profile.phone}\nJob: ${job.title} at ${job.company || ''}\nAd: ${(job.text || '').slice(0, 3000)}\nLanguage: ${lang}`, { maxTokens: 400 });
}

// New wording for lines of the user's own CV, for one job. The caller checks every line.
async function tailorCv(keys, profile, { job, items }) {
  const sys = 'You are a senior CV editor. Adapt lines of an existing English CV to one job ad WITHOUT changing the layout. Rules: English only. Use only facts already in the CV or told by the candidate; ' +
    'never add skills, tools, numbers, employers, titles, dates or results that are not there; keep every number. Keep the meaning of each line and most of its words; use the ad\'s own terms only when they mean the same thing. ' +
    'Professional, concise, active voice, no first person, no buzzwords, same punctuation style and tense as the original. Each text must be close to the original length and never longer than its max characters. ' +
    'Leave out lines that are already good. If a candidate answer adds a relevant true detail to a line, include it. Return {"changes":[{"id":"...","text":"..."}]}.';
  const r = await chatJSON(keys, sys, `${who(profile)}\nJob: ${job.title} at ${job.company || ''}\nAd: ${(job.text || '').slice(0, 2500)}\nCV lines: ${JSON.stringify(items).slice(0, 6500)}`, { maxTokens: 3000 });
  return Array.isArray(r?.changes) ? r.changes : null;
}

// Arabic answers → English CV wording. Same shape back, nothing added.
async function cvToEnglish(keys, cv) {
  const sys = 'Translate this CV data to professional English for a CV. Same JSON shape and same number of entries. Do not add or remove facts. Transliterate names of people and companies (use the official English name if well known). ' +
    'Bullets: short, past tense for past jobs, start with an action verb. No Arabic letters anywhere.';
  return chatJSON(keys, sys, JSON.stringify(cv).slice(0, 11000), { maxTokens: 3500 });
}

async function draftReply(keys, profile, incoming, context = '') {
  const sys = 'You draft a reply for the candidate to a recruiter/company message. Polite, short, helpful. If they propose an interview, accept and offer availability. ' +
    'Never state a salary number; say it is negotiable. No invented facts. Same language as the incoming message.';
  return chat(keys, sys, `${who(profile)}\nPhone: ${profile.phone}\nContext: ${context}\nIncoming message:\n${String(incoming).slice(0, 4000)}`, { maxTokens: 400 });
}

async function profileSuggestions(keys, profile, cvText) {
  const sys = 'You are a senior LinkedIn profile writer for the Saudi job market. Use only facts from the candidate CV and answers; never invent numbers, employers, tools, certificates or results. English only, except tips. Return JSON: ' +
    '{"headline": "target job title first, then 2-4 searchable strengths, then city, separated by |, max 210 chars", ' +
    '"about": "180-260 words, first person, short paragraphs: who I am and years, what I do best with real examples from the CV, core skills line, what role I want and where, contact email", ' +
    '"skills": ["up to 15 real skills recruiters search for, most relevant first"], ' +
    '"tips": ["up to 6 short tips in simple Saudi Arabic about THIS profile: what is weak and exactly how to fix it"]}';
  return chatJSON(keys, sys, `${who(profile)}\nCV:\n${String(cvText || '').slice(0, 8000)}`, { maxTokens: 1200 });
}

async function improveCv(keys, profile, cv) {
  const sys = 'Improve this CV for ATS and recruiters without inventing anything. Keep the same facts; tighten wording; strong action verbs; ' +
    'keep it to one page; English only. Never remove a job, date, number, course or contact detail. Return the same JSON shape you received.';
  return chatJSON(keys, sys, JSON.stringify({ target: profile.titles, cv }).slice(0, 10000), { maxTokens: 2500 });
}

// A few extra interview questions about gaps in what the user told us.
async function interviewQuestions(keys, profile) {
  const sys = 'You interview a job seeker so their applications can be specific and true. Read what they already said and return JSON {"questions": ["..."]} ' +
    'with 3 to 5 short follow-up questions in Saudi Arabic dialect about missing, concrete details that employers in their target roles ask about ' +
    '(scope, numbers, tools, responsibilities, results). Do not repeat anything already answered. Never ask for ID numbers, passwords, bank details, religion, health or family status.';
  const r = await chatJSON(keys, sys, who(profile), { maxTokens: 500 });
  return Array.isArray(r?.questions) ? r.questions.filter(q => typeof q === 'string' && q.trim().length > 5).map(q => q.trim().slice(0, 300)).slice(0, 5) : [];
}

module.exports = { tailorCv, cvToEnglish, interviewQuestions, PROVIDERS, ORDER, enabled, available, chat, chatJSON, test, answerQuestion, coverNote, draftReply, profileSuggestions, improveCv, lastError: () => lastError };
