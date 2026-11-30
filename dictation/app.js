/* ════════════════════════════════════════════════════════════════
   WriteRight ✎ — dictation practice
   data: window.DICT (built by build_dictation.py from Master Vocab)
   ════════════════════════════════════════════════════════════════ */
(() => {
'use strict';

const $ = (s) => document.querySelector(s);
const D = window.DICT;

const TRICKY_KEY = 'writeRight.tricky.v1';
const STATS_KEY = 'writeRight.stats.v1';
const SRS_KEY = 'writeRight.srs.v1';
const DAYS_KEY = 'writeRight.days.v1';
const THEME_KEY = 'writeRight.theme';
const VOICE_KEY = 'writeRight.voice';
const RATE_KEY = 'writeRight.rate';
const MIX_KEY = 'writeRight.mix';
const ARTICLE_KEY = 'writeRight.article';

const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

/* ── state ─────────────────────────────────────────────────── */

const S = {
  level: 'A1',            // selected deck
  mode: 'sentence',       // 'word' | 'sentence'
  answer: 'type',         // 'type' | 'book'
  len: 10,                // items per session (0 = all)
  shuffle: true,
  letters: new Set(),     // empty = ALL; otherwise first letters to keep
  queue: [],              // [{m,t,i,p,g,w,hint}]
  i: 0,
  right: 0, wrong: 0,
  missed: [],
  checked: false,         // current card checked/revealed
  review: false,          // session from tricky / missed
  fromTricky: false,
  rate: load(RATE_KEY, 0.9),   // speaking speed (voice picker)
  mix: load(MIX_KEY, false),   // shuffle voices: new voice each card
  curVoice: null,              // voice for the current card
  article: load(ARTICLE_KEY, ''),  // last pasted article text
  fromArticle: false,          // current session is article dictation
};

let tricky = load(TRICKY_KEY, {});
let stats = load(STATS_KEY, { total: 0, right: 0 });
let srs = load(SRS_KEY, {});     // key -> { item, b: box 0..6, d: due timestamp }
let days = load(DAYS_KEY, []);   // ISO days practiced — for the streak

const DAY_MS = 864e5;
const todayStr = () => new Date().toISOString().slice(0, 10);

function logPracticeDay() {
  if (!days.includes(todayStr())) {
    days.push(todayStr());
    save(DAYS_KEY, days);
  }
}

function streakDays() {
  const set = new Set(days);
  let s = 0;
  const d = new Date();
  if (!set.has(d.toISOString().slice(0, 10))) d.setDate(d.getDate() - 1);
  while (set.has(d.toISOString().slice(0, 10))) { s++; d.setDate(d.getDate() - 1); }
  return s;
}

/* SRS boxes: miss = box 0 (due now), right = box+1 and due in `box` days */
function srsTouch(key, item, ok) {
  const e = srs[key] || { item, b: 0, d: 0 };
  e.item = item;                                   // keep freshest data
  if (ok) { e.b = Math.min((e.b || 0) + 1, 6); e.d = Date.now() + Math.max(1, e.b) * DAY_MS; }
  else { e.b = 0; e.d = Date.now(); }
  srs[key] = e;
  const keys = Object.keys(srs);
  if (keys.length > 2000) delete srs[keys[0]];    // cap storage
  save(SRS_KEY, srs);
}

const dueItems = () => Object.values(srs).filter((e) => (e.d || 0) <= Date.now());

/* ── speech ────────────────────────────────────────────────── */

let VOICE = null;
let VOICES = [];

const voiceKey = (v) => `${v.name} (${v.lang})`;
const GOOD_VOICE = /google|natural|neural|siri|premium|enhanced|samantha|aria|jenny|guy|libby|sonia|daniel|zira/i;

function autoVoice() {
  return (
    VOICES.find((v) => /en[-_]US/i.test(v.lang) && /google/i.test(v.name)) ||
    VOICES.find((v) => /en[-_]US/i.test(v.lang) && /natural|neural/i.test(v.name)) ||
    VOICES.find((v) => /en[-_]US/i.test(v.lang) && GOOD_VOICE.test(v.name)) ||
    VOICES.find((v) => /en[-_]US/i.test(v.lang)) ||
    VOICES.find((v) => /^en/i.test(v.lang)) || null
  );
}

function applyStoredVoice() {
  const stored = load(VOICE_KEY, '');
  VOICE = (stored && VOICES.find((v) => voiceKey(v) === stored)) || autoVoice();
}

function loadVoices() {
  VOICES = 'speechSynthesis' in window ? speechSynthesis.getVoices() : [];
  applyStoredVoice();
  populateVoiceSel();
}

function populateVoiceSel() {
  const sel = $('#voice-sel');
  if (!sel) return;
  if (!VOICES.length) {
    sel.innerHTML = '<option value="">No voices found — using browser default</option>';
    return;
  }
  let list = VOICES.filter((v) => /^en/i.test(v.lang));
  if (!list.length) list = [...VOICES];
  // clearest first: recommended voices on top, then en-US, en-GB, rest A-Z
  list.sort((a, b) => {
    const ga = GOOD_VOICE.test(a.name) ? 0 : 1, gb = GOOD_VOICE.test(b.name) ? 0 : 1;
    if (ga !== gb) return ga - gb;
    const la = a.lang.replace('_', '-'), lb = b.lang.replace('_', '-');
    const rank = (l) => (l === 'en-US' ? 0 : l === 'en-GB' ? 1 : /^en/.test(l) ? 2 : 3);
    if (rank(la) !== rank(lb)) return rank(la) - rank(lb);
    return a.name.localeCompare(b.name);
  });
  const current = VOICE ? voiceKey(VOICE) : '';
  sel.innerHTML =
    list.map((v) => {
      const star = GOOD_VOICE.test(v.name) ? '★ ' : '';
      return `<option value="${esc(voiceKey(v))}"${voiceKey(v) === current ? ' selected' : ''}>${star}${esc(v.name)} — ${esc(v.lang)}</option>`;
    }).join('');
}

function speak(text, rate, voice) {
  if (!('speechSynthesis' in window)) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = voice || S.curVoice || VOICE;
    u.lang = v ? v.lang : 'en-US';
    u.rate = rate;
    u.pitch = 1;
    if (v) u.voice = v;
    const btn = $('#btn-play');
    btn.classList.add('speaking');
    u.onend = u.onerror = () => btn.classList.remove('speaking');
    speechSynthesis.speak(u);
  } catch { /* ignore */ }
}

/* a random English voice for shuffle mode */
function randomVoice() {
  const en = VOICES.filter((v) => /^en/i.test(v.lang));
  const pool = en.length ? en : VOICES;
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : VOICE;
}

/* ── voice modal ───────────────────────────────────────────── */

function openVoice() {
  loadVoices();                      // refresh list & selection
  $('#rate').value = S.rate;
  $('#rate-val').textContent = S.rate.toFixed(2) + '×';
  $('#mix-toggle').setAttribute('aria-checked', S.mix);
  $('#voice-modal').hidden = false;
}
const closeVoice = () => { $('#voice-modal').hidden = true; };

function bindVoiceModal() {
  $('#btn-voice').addEventListener('click', openVoice);
  $('#btn-voice-p').addEventListener('click', openVoice);
  $('#voice-close').addEventListener('click', closeVoice);
  $('#voice-modal').addEventListener('click', (e) => {
    if (e.target === $('#voice-modal')) closeVoice();
  });
  $('#voice-sel').addEventListener('change', (e) => {
    save(VOICE_KEY, e.target.value);
    applyStoredVoice();
    if (!S.mix) S.curVoice = VOICE;
    speak('This is how I sound now. Can you hear me clearly?', S.rate, VOICE);
  });
  $('#rate').addEventListener('input', (e) => {
    S.rate = +e.target.value;
    $('#rate-val').textContent = S.rate.toFixed(2) + '×';
    save(RATE_KEY, S.rate);
  });
  $('#rate').addEventListener('change', () => speak('Normal speed sounds like this.', S.rate, VOICE));
  $('#mix-toggle').addEventListener('click', () => {
    S.mix = !S.mix;
    $('#mix-toggle').setAttribute('aria-checked', S.mix);
    save(MIX_KEY, S.mix);
    if (!S.mix) S.curVoice = VOICE;
  });
  $('#voice-test').addEventListener('click', () => {
    speak('The thought of a Thursday birthday really threw me.', S.rate, VOICE);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#voice-modal').hidden) closeVoice();
  });
}

/* ── normalization + diff ──────────────────────────────────── */

const clean = (s) =>
  s.toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

// compare letters (word mode) — ignore case/outer punctuation
const normWord = (s) => clean(s).replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
// compare words (sentence mode) — forgiving about punctuation & doubling spaces
const normSent = (s) =>
  clean(s).replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();

/* LCS diff -> ops: {o:'m'|'del'|'ins', t?, y?} over units */
function diff(target, typed) {
  const n = target.length, m = typed.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = target[i] === typed[j]
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (target[i] === typed[j]) { ops.push({ o: 'm', t: target[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ o: 'del', t: target[i] }); i++; }
    else { ops.push({ o: 'ins', y: typed[j] }); j++; }
  }
  while (i < n) ops.push({ o: 'del', t: target[i++] });
  while (j < m) ops.push({ o: 'ins', y: typed[j++] });
  return ops;
}

function renderDiff(item, typedRaw) {
  const isWord = item.m !== 'sentence';   // letter diff for word & meaning modes
  const goal = isWord ? normWord(item.t) : normSent(item.t).split(' ');
  const yours = isWord ? normWord(typedRaw) : normSent(typedRaw).split(' ');
  const ops = diff(goal, yours);
  let yHtml = '', gHtml = '';
  for (const op of ops) {
    if (isWord) {
      if (op.o === 'm') { yHtml += `<b class="w-ok">${esc(op.t)}</b>`; gHtml += esc(op.t); }
      else if (op.o === 'del') { gHtml += `<b class="w-miss">${esc(op.t)}</b>`; }
      else { yHtml += `<b class="w-extra">${esc(op.y)}</b>`; }
    } else {
      if (op.o === 'm') { yHtml += `<b class="w-ok">${esc(op.t)}</b> `; gHtml += `${esc(op.t)} `; }
      else if (op.o === 'del') { gHtml += `<b class="w-miss">${esc(op.t)}</b> `; }
      else { yHtml += `<b class="w-extra">${esc(op.y)}</b> `; }
    }
  }
  const nUnits = goal.length;
  const matched = ops.filter((o) => o.o === 'm').length;
  return { yHtml, gHtml, pct: nUnits ? Math.round((matched / nUnits) * 100) : 0 };
}

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* keep the writing box growing with what you write (keyboard or Apple Pencil) */
function autoGrow(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, Math.round(window.innerHeight * 0.4)) + 'px';
}

/* ── article mode: split pasted text into dictation sentences ── */

function splitSentences(text) {
  if (!text || !text.trim()) return [];
  let t = text.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ');
  // protect dots that are NOT sentence ends: abbreviations, initials-style e.g./i.e., decimals
  t = t.replace(/\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|Mt|vs|etc|approx|Inc|Ltd|Co|No|Fig|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\./gi, '$1\u0001');
  // internal dots only: the trailing dot stays a real sentence boundary
  t = t.replace(/\b(e)\.(g)\b/gi, '$1\u0001$2');
  t = t.replace(/\b(i)\.(e)\b/gi, '$1\u0001$2');
  t = t.replace(/\b(a)\.(m)\b/gi, '$1\u0001$2');
  t = t.replace(/\b(p)\.(m)\b/gi, '$1\u0001$2');
  t = t.replace(/\b(U)\.(S)\b/g, '$1\u0001$2');
  t = t.replace(/\b(U)\.(K)\b/g, '$1\u0001$2');
  t = t.replace(/(\d)\.(\d)/g, '$1\u0001$2');

  const out = [];
  let buf = '';
  const push = () => {
    const s = buf.replace(/\u0001/g, '.').replace(/\s+/g, ' ')
      .replace(/^[\s"'“‘]+/, '').replace(/[\s"'”’]+$/, '').trim();
    if (s.length > 1) out.push(s);
    buf = '';
  };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    buf += c;
    if (c === '.' || c === '!' || c === '?' || c === '\n') {
      let j = i + 1;
      let ws = '';
      while (j < t.length && /[ \n]/.test(t[j])) { ws += ' '; j++; }
      const next = t[j] || '';
      // boundary: end of text, paragraph break, or next chunk starts a new sentence
      if (c === '\n' && !buf.trim()) { buf = ''; i = j - 1; continue; }
      if (next === '' || /[A-Z0-9"'“‘(\[]/.test(next) || c === '\n') {
        push();
      } else {
        buf += ws;   // keep the space inside the sentence
      }
      i = j - 1;
    }
  }
  push();
  return out;
}

/* ── home: decks + letters + options ───────────────────────── */

const AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

// source list for the current level+mode (before the A–Z letter filter)
function basePool() {
  if (S.mode === 'sentence') return D.sentences[S.level] || [];
  const base = D.words[S.level] || [];
  if (S.mode === 'meaning') return base.filter((e) => e.g);   // needs a gloss to read out
  if (S.mode === 'pron') return base.filter((e) => e.n || e.s); // needs a pronunciation note
  return base;
}

// pool for the current level+mode, honoring the A–Z letter filter
function poolFor() {
  const base = basePool();
  if (!S.letters.size) return base;
  const key = (e) => (S.mode === 'sentence' ? (e.w || e.t) : e.t).charAt(0).toUpperCase();
  return base.filter((e) => S.letters.has(key(e)));
}

function renderLetters() {
  const base = basePool();
  const counts = {};
  for (const e of base) {
    const L = (S.mode === 'sentence' ? (e.w || e.t) : e.t).charAt(0).toUpperCase();
    counts[L] = (counts[L] || 0) + 1;
  }
  const letters = AZ.filter((L) => counts[L]);

  const html =
    `<button class="lt lt-all" data-lt="*" aria-pressed="${!S.letters.size}">ALL</button>` +
    letters
      .map((L) => `<button class="lt" data-lt="${L}" aria-pressed="${S.letters.has(L)}">${L}</button>`)
      .join('');
  $('#letters').innerHTML = html;

  const n = poolFor().length;
  const kind = S.mode === 'word' ? 'words' : S.mode === 'meaning' ? 'meanings' : S.mode === 'pron' ? 'words' : 'sentences';
  const sel = S.letters.size ? [...S.letters].sort().join(', ') : 'ALL';
  $('#letters-count').textContent = `${n.toLocaleString()} ${kind} · ${sel}`;
}

/* mode-aware home UI: article box vs letters/length panels */
function updateArticleUI() {
  const n = splitSentences(S.article).length;
  $('#article-count').textContent = n
    ? `${n} sentence${n === 1 ? '' : 's'} found`
    : 'Paste or write your text here';
  $('#btn-start').disabled = S.mode === 'article' && n === 0;
}

function updateModeUI() {
  const isArt = S.mode === 'article';
  $('#article-wrap').hidden = !isArt;
  $('#letters-wrap').hidden = isArt;
  $('#row-opts').hidden = isArt;          // order & length are fixed for articles
  $('#answer-step').hidden = isArt || S.mode === 'pron';   // pron = speaking only, no answer choice
  $('#answer-step-label').hidden = isArt || S.mode === 'pron';
  if (!isArt) renderLetters();
  updateArticleUI();
}

/* sentence-only decks (CONV / PHRASES): no word data, so word modes don't apply */
function syncModeForDeck() {
  const sentOnly = !D.words[S.level];
  ['#mode-word', '#mode-meaning', '#mode-pron'].forEach((sel) => { $(sel).disabled = sentOnly; });
  if (sentOnly && S.mode !== 'sentence' && S.mode !== 'article') {
    S.mode = 'sentence';
    const all = { '#mode-word': 'word', '#mode-sentence': 'sentence', '#mode-meaning': 'meaning', '#mode-pron': 'pron', '#mode-article': 'article' };
    Object.entries(all).forEach(([sel, val]) => $(sel).setAttribute('aria-pressed', val === 'sentence'));
    updateModeUI();
  }
}

function renderHome() {
  // decks
  const counts = D.meta.counts;
  const order = ['A1', 'A2', 'B1', 'B2', 'C1', 'EXTRA', 'CONV', 'PHRASES'].filter((k) => counts[k]);
  $('#decks').innerHTML = order
    .map((k) => {
      const c = counts[k];
      const meta = c.words
        ? `<b>${c.words}</b> words<br><b>${c.sentences}</b> sentences`
        : `<b>${c.sentences.toLocaleString()}</b> sentences`;
      return `<button class="deck" data-lvl="${k}" aria-pressed="${k === S.level}">
        <div class="dk-lvl">${k}</div>
        <div class="dk-name">${esc(c.name)}</div>
        <div class="dk-meta">${meta}</div>
      </button>`;
    })
    .join('');
  syncModeForDeck();

  renderLetters();
  const ai = $('#article-in');
  if (document.activeElement !== ai) ai.value = S.article;
  updateModeUI();

  // spaced review: items due today
  const due = dueItems();
  $('#due-quick').hidden = due.length === 0;
  $('#due-text').innerHTML = `<b id="due-n">${due.length}</b> word${due.length === 1 ? '' : 's'} ready for review`;

  // tricky
  const n = Object.keys(tricky).length;
  $('#tricky-quick').hidden = n === 0;
  $('#tricky-n').textContent = n;
  $('#tricky-text').innerHTML = `<b id="tricky-n">${n}</b> tricky item${n === 1 ? '' : 's'} waiting`;

  // overall stats (+ streak)
  const pct = stats.total ? Math.round((stats.right / stats.total) * 100) + '%' : '—';
  const streak = streakDays();
  $('#stats-pct').textContent = pct;
  $('#stats-n').textContent = stats.total
    ? `${stats.total} done${streak >= 1 ? ` · 🔥 ${streak}` : ''}`
    : 'no practice yet';
}

function bindHome() {
  $('#decks').addEventListener('click', (e) => {
    const b = e.target.closest('.deck');
    if (!b) return;
    S.level = b.dataset.lvl;
    document.querySelectorAll('.deck').forEach((d) => d.setAttribute('aria-pressed', d === b));
    syncModeForDeck();
    renderLetters();
  });

  // A–Z / ALL multi-select
  $('#letters').addEventListener('click', (e) => {
    const b = e.target.closest('.lt');
    if (!b) return;
    const lt = b.dataset.lt;
    if (lt === '*') S.letters.clear();
    else if (S.letters.has(lt)) S.letters.delete(lt);
    else S.letters.add(lt);
    renderLetters();
  });

  // 5-way mode group: word / sentence / meaning / pron / article
  const MODES = { '#mode-word': 'word', '#mode-sentence': 'sentence', '#mode-meaning': 'meaning', '#mode-pron': 'pron', '#mode-article': 'article' };
  Object.entries(MODES).forEach(([sel, val]) => {
    $(sel).addEventListener('click', () => {
      S.mode = val;
      Object.keys(MODES).forEach((s) => $(s).setAttribute('aria-pressed', s === sel));
      updateModeUI();
    });
  });

  // article box: live count + autosave
  $('#article-in').addEventListener('input', (e) => {
    S.article = e.target.value;
    save(ARTICLE_KEY, S.article);
    updateArticleUI();
  });
  $('#btn-article-clear').addEventListener('click', () => {
    S.article = '';
    save(ARTICLE_KEY, '');
    $('#article-in').value = '';
    updateArticleUI();
    $('#article-in').focus();
  });

  const pick = (id, key, val) => {
    $(id).addEventListener('click', () => {
      S[key] = val;
      const pair = [id, id.endsWith('type') ? id.replace(/type$/, 'book') : '#answer-type'];
      pair.forEach((sel) => $(sel).setAttribute('aria-pressed', sel === id));
    });
  };
  pick('#answer-type', 'answer', 'type');
  pick('#answer-book', 'answer', 'book');

  $('#len-chips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip-ch'); if (!b) return;
    S.len = +b.dataset.len;
    $$('#len-chips .chip-ch').forEach((c) => c.setAttribute('aria-pressed', c === b));
  });
  $('#ord-chips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip-ch'); if (!b) return;
    S.shuffle = b.dataset.shuf === '1';
    $$('#ord-chips .chip-ch').forEach((c) => c.setAttribute('aria-pressed', c === b));
  });

  $('#btn-start').addEventListener('click', () => startSession(false));
  $('#btn-tricky').addEventListener('click', () => startSession(true));
  $('#btn-due').addEventListener('click', startDueReview);
  $('#btn-backup').addEventListener('click', backupProgress);
  $('#btn-restore').addEventListener('click', () => $('#restore-file').click());
  $('#restore-file').addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (f) restoreProgress(f);
    e.target.value = '';
  });
}

/* spaced review: practise the words that are due today */
function startDueReview() {
  const due = dueItems();
  if (!due.length) return;
  let pool = due.map((e) => ({ ...e.item, hint: false }));
  shuffle(pool);
  const len = S.len > 0 ? S.len : 10;
  pool = pool.slice(0, len);
  S.queue = pool;
  S.i = 0; S.right = 0; S.wrong = 0; S.missed = [];
  S.review = true; S.fromTricky = false; S.fromArticle = false;
  show('practice');
  loadCard();
}

/* ── backup & restore ──────────────────────────────────────── */

function backupMsg(txt) {
  const el = $('#backup-msg');
  el.textContent = txt;
  clearTimeout(backupMsg._t);
  backupMsg._t = setTimeout(() => { el.textContent = ''; }, 4000);
}

function backupProgress() {
  try {
    const data = { app: 'writeright', version: 1, saved: new Date().toISOString(), keys: {} };
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.indexOf('writeRight.') === 0) data.keys[k] = localStorage.getItem(k);
    }
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `writeright-backup-${todayStr()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    backupMsg('Backup file saved ✓ — keep it somewhere safe');
  } catch { backupMsg('Backup failed — storage not readable'); }
}

function restoreProgress(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (!data || data.app !== 'writeright' || !data.keys) throw new Error('bad file');
      Object.entries(data.keys).forEach(([k, v]) => {
        if (k.indexOf('writeRight.') === 0) localStorage.setItem(k, v);
      });
      backupMsg('Progress restored ✓ — reloading…');
      setTimeout(() => location.reload(), 900);
    } catch { backupMsg('That file is not a WriteRight backup'); }
  };
  reader.readAsText(file);
}

const $$ = (s) => [...document.querySelectorAll(s)];

/* ── session ───────────────────────────────────────────────── */

function itemOf(mode, e) {
  return {
    m: mode, t: e.t, i: e.i || '', p: e.p || '', g: e.g || '', w: e.w || '',
    fm: e.fm || [], ex: mode === 'sentence' ? [] : (e.ex || []),
    s: e.s || '', n: e.n || '',
    mi: 0, ci: -1,
    hint: false,
  };
}

function startSession(fromTricky) {
  let pool;
  const isArticle = !fromTricky && S.mode === 'article';
  if (fromTricky) {
    pool = Object.values(tricky).map((x) => ({ ...x, hint: false }));
    S.review = true; S.fromTricky = true; S.fromArticle = false;
  } else if (isArticle) {
    const sents = splitSentences($('#article-in').value || S.article);
    if (!sents.length) return;
    S.article = $('#article-in').value;
    save(ARTICLE_KEY, S.article);
    pool = sents.map((t) => ({ m: 'sentence', t, i: '', p: '', g: '', w: '', ex: [], hint: false }));
    S.review = false; S.fromTricky = false; S.fromArticle = true;
  } else {
    pool = poolFor().map((e) => itemOf(S.mode, e));
    S.review = false; S.fromTricky = false; S.fromArticle = false;
  }
  if (!pool.length) return;

  pool = [...pool];
  if (S.shuffle && !isArticle) shuffle(pool);
  else if (!isArticle) pool.sort((a, b) => a.t.localeCompare(b.t));
  if (S.len > 0 && !isArticle) pool = pool.slice(0, S.len);

  S.queue = pool;
  S.i = 0; S.right = 0; S.wrong = 0; S.missed = [];
  show('practice');
  loadCard();
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* ── practice card ─────────────────────────────────────────── */

/* show/hide BOTH next buttons (sticky top bar + bottom) together */
const setNext = (v) => {
  $('#btn-next').hidden = !v;
  $('#btn-next-top').hidden = !v;
};

function cur() { return S.queue[S.i]; }

/* every meaning of the word as [short gloss, full definition]:
   fm = [["an official male speaker", "A man who speaks officially…"], …].
   Items saved before the full meanings existed only carry the short glosses. */
const meaningsOf = (it) =>
  (it.fm && it.fm.length ? it.fm
    : it.gs && it.gs.length ? it.gs.map((g) => [g, ''])
    : [[it.g || '', '']]);

/* does a text contain the answer word? ('to help someone' for HELP) */
const leaksWord = (s, w) => {
  const re = wordRe(w);
  if (!re || !s) return false;
  re.lastIndex = 0;
  return re.test(s);
};

/* senses that would give the answer away are asked last, when there is a clean one */
const promptMeanings = (it) => {
  const ms = meaningsOf(it);
  const bad = (m) => leaksWord(m.join(' '), it.t);
  return ms.some(bad) ? [...ms.filter((m) => !bad(m)), ...ms.filter(bad)] : ms;
};

/* 'an official male speaker — A man who speaks officially for an organization or government.' */
const fullTextOf = ([g, d]) => (d ? `${g} — ${d}` : g);

/* what the speaker reads: a full stop is a cleaner pause than a dash. A part that
   contains the answer word is left out — 'the activity of dancing' + 'The activity
   or skill of moving to music.' is read as the definition alone. */
const speakTextOf = ([g, d], w) => {
  let gs = leaksWord(g, w) && d && !leaksWord(d, w) ? '' : g;   // gloss gives it away
  let ds = leaksWord(d, w) && gs && !leaksWord(gs, w) ? '' : d; // definition gives it away
  const txt = !gs ? (ds || g) : ds ? `${gs.replace(/[.!?]+$/, '')}. ${ds}` : gs;
  // nothing clean at all ('the activity of reading') — leave a pause where the word was
  return leaksWord(txt, w) ? txt.replace(wordRe(w), '…').replace(/\s+([.,;:!?])/g, '$1') : txt;
};

/* what the speaker says for a card: the word/sentence itself, or its meaning */
const promptOf = (it) => {
  if (it.m !== 'meaning') return it.t;
  const ms = promptMeanings(it);
  return speakTextOf(ms[(it.mi ?? 0) % ms.length], it.t);
};

/* whole-word match for a word, safe for regex characters */
function wordRe(w) {
  if (!w) return null;
  try { return new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'ig'); }
  catch { return null; }
}

/* hide the target word if a text (gloss / example) happens to contain it */
function maskWordInText(s, w) {
  if (!s || !w) return s || '';
  const re = wordRe(w);
  return re ? s.replace(re, '___') : s;
}

/* examples that contain the word — the ones we can blank out */
const clozeExamplesOf = (it) => (it.ex || []).filter((s) => {
  const re = wordRe(it.t);
  if (!re) return false;
  re.lastIndex = 0;
  return re.test(s);
});

function loadCard() {
  const it = cur();
  S.checked = false;

  // voice for this card: a fresh random one in shuffle mode
  S.curVoice = S.mix ? randomVoice() : VOICE;

  const kind = it.m === 'word' ? 'word' : it.m === 'meaning' ? 'meaning' : it.m === 'pron' ? 'pronounce' : 'sentence';
  $('#listen-tag').textContent =
    `${kind} · ${S.fromTricky ? 'tricky' : S.fromArticle ? 'article' : S.level}${S.mix ? ' · 🎙' : ''}`;
  $('#listen-sub').textContent =
    (it.m === 'word'
      ? 'Listen and write the word'
      : it.m === 'meaning'
        ? 'Which word means this? Write the word'
        : it.m === 'pron'
          ? 'Listen, say it out loud — then check'
          : 'Listen and write the sentence') +
    (S.mix ? ' — a new voice each card' : '');

  // meaning mode: show the gloss (with the answer masked out of it)
  const isMeaning = it.m === 'meaning';
  $('#meaning-box').hidden = !isMeaning;
  $('#btn-other').hidden = !isMeaning;      // cycle the word's other meanings
  $('#btn-cloze').hidden = !isMeaning;      // example sentence with a blank
  $('#cloze-line').hidden = true;
  if (isMeaning) {
    it.mi = it.mi ?? 0;
    it.ci = it.ci ?? -1;
    const pos = $('#meaning-pos');
    if (it.p) { pos.hidden = false; pos.textContent = it.p; }
    else pos.hidden = true;
    showMeaning();
    // hide the cycle button when the word really has just one meaning
    $('#btn-other').hidden = promptMeanings(it).length < 2;
  }

  $('#type-label').textContent =
    it.m === 'meaning' ? 'Type the word it means'
    : it.m === 'pron' ? 'Say it out loud, then type it'
    : 'Write what you hear';
  $('#hint-line').hidden = true;

  // reset answer areas — pronounce is a pure speaking drill: no typing ever
  const isPron = it.m === 'pron';
  $('#area-type').hidden = isPron || S.answer !== 'type';
  $('#area-book').hidden = !isPron && S.answer !== 'book';
  if (isPron) {
    $('#book-label').textContent = 'Say it out loud 🗣';
    $('#book-note').textContent = 'No typing in this mode — listen, repeat the word clearly, then check the stress and sounds.';
    $('#book-reveal-label').textContent = 'I said it ▸ Show answer';
    $('#grade-q-txt').textContent = 'Did you say it right?';
  } else {
    $('#book-label').textContent = 'Write it in your book ✎';
    $('#book-note').textContent = 'No typing here — listen as many times as you like, write the word or sentence in your notebook, then check yourself.';
    $('#book-reveal-label').textContent = 'Show answer';
    $('#grade-q-txt').textContent = 'Did you get it right in your book?';
  }
  $('#result-card').hidden = true;
  $('#grade-row').hidden = true;
  setNext(false);
  const inp = $('#type-in');
  inp.value = '';
  inp.classList.remove('done-ok', 'done-bad');
  inp.readOnly = false;
  autoGrow(inp);

  // progress + score
  $('#prac-i').textContent = S.i + 1;
  $('#prac-n').textContent = S.queue.length;
  $('#bar-fill').style.width = `${(S.i / S.queue.length) * 100}%`;
  $('#sc-ok').textContent = `✓ ${S.right}`;
  $('#sc-bad').textContent = `✗ ${S.wrong}`;

  if (S.answer === 'type' && !isPron) setTimeout(() => inp.focus(), 60);
  play();
}

function play() { speak(promptOf(cur()), S.rate); }

/* ── meaning-mode helpers: cycle glosses, blanked examples ─── */

function showMeaning() {
  const it = cur();
  const ms = promptMeanings(it);
  const idx = it.mi % ms.length;
  const [g, d] = ms[idx];
  // 'AN OFFICIAL MALE SPEAKER — A man who speaks officially for an organization or government.'
  $('#meaning-txt').innerHTML =
    `<span class="mg">${esc(maskWordInText(g, it.t))}</span>` +
    (d ? `<span class="md"> — ${esc(maskWordInText(d, it.t))}</span>` : '');
  $('#meaning-lab').textContent =
    ms.length > 1 ? `✦ it means · ${idx + 1}/${ms.length}` : '✦ it means';
}

/* stuck? try the word's next meaning */
function otherMeaning() {
  const it = cur();
  const ms = promptMeanings(it);
  if (ms.length < 2) return;
  it.mi = ((it.mi ?? 0) + 1) % ms.length;
  it.hint = true;                       // used help — marks the card in results
  showMeaning();
  speak(promptOf(it), S.rate);           // say the new meaning too
}

/* show an example with the word blanked: 'I was ___ to call you.' */
function showCloze() {
  const it = cur();
  const el = $('#cloze-line');
  const cands = clozeExamplesOf(it);
  it.hint = true;
  if (!cands.length) {
    el.textContent = 'No example with a blank for this one — try the letter hint (h).';
    el.hidden = false;
    return;
  }
  it.ci = ((it.ci ?? -1) + 1) % cands.length;
  el.textContent = maskWordInText(cands[it.ci], it.t);
  el.hidden = false;
}

function showHint() {
  const it = cur();
  it.hint = true;
  const el = $('#hint-line');
  if (it.m === 'sentence') {
    const ws = it.t.split(' ');
    el.textContent = ws.map((w) => w[0] + '·').join(' ') + `  (${ws.length} words)`;
  } else {
    // word & meaning: reveal the first letter, dot the rest
    const letters = it.t.split('');
    el.textContent = letters.map((c, i) =>
      i === 0 || !/[a-z]/i.test(c) ? c : '·').join('');
  }
  el.hidden = false;
}

function reveal(diffData, selfAssess) {
  const it = cur();
  S.checked = true;
  $('#result-card').hidden = false;

  const v = $('#verdict');
  if (selfAssess) {
    v.className = 'verdict self';
    v.textContent = 'Check your book ✎';
  } else if (diffData.ok) {
    v.className = 'verdict ok';
    v.textContent = '✓ Perfect!';
  } else {
    v.className = 'verdict bad';
    v.textContent = `✗ ${diffData.pct}% close — look again`;
  }

  $('#reveal-text').textContent = it.t;
  $('#reveal-ipa').textContent = it.m !== 'sentence' && it.i ? it.i : '';

  // pronunciation clinic: stress + common-mistake note (word & pronounce modes)
  const prBox = $('#reveal-pron');
  if (it.m !== 'sentence' && (it.s || it.n)) {
    prBox.hidden = false;
    prBox.innerHTML =
      (it.s ? `<b class="rp-stress">${esc(it.s)}</b>` : '') +
      (it.n ? `<span class="rp-note">${esc(it.n)}</span>` : '');
  } else {
    prBox.hidden = true;
  }
  // meaning: the sense that was on the card in full, then the other senses as short glosses;
  // word mode: the first meaning in full; sentence mode: the short gloss of its word
  let glossAll;
  if (it.m === 'meaning') {
    const ms = promptMeanings(it);
    const shown = (it.mi ?? 0) % ms.length;
    const rest = ms.filter((_, i) => i !== shown).map((m) => m[0]);
    glossAll = fullTextOf(ms[shown]) + (rest.length ? ` · also: ${rest.join(' · ')}` : '');
  } else if (it.m === 'word') {
    glossAll = fullTextOf(meaningsOf(it)[0]);
  } else {
    glossAll = it.g;
  }
  $('#reveal-gloss').innerHTML = (glossAll && it.m !== 'pron')   // pron = sound focus, no meaning
    ? `<b>${it.m === 'sentence' && it.w ? esc(it.w) + ' — ' : ''}${esc(glossAll)}</b>`
    : '';

  // word & meaning modes: a different example sentence each time this word appears
  const exBox = $('#reveal-ex');
  if (it.m !== 'sentence' && it.m !== 'pron' && it.ex && it.ex.length) {
    const s = it.ex[Math.floor(Math.random() * it.ex.length)];
    exBox.hidden = false;
    $('#reveal-ex-text').innerHTML =
      `<span class="ex-lab">example · tap to hear</span>${esc(s)}`;
  } else {
    exBox.hidden = true;
  }

  // meaning & pronounce modes: say the answer word out loud so it sticks
  if (it.m === 'meaning' || it.m === 'pron') setTimeout(() => speak(it.t, S.rate * 0.95), 420);

  // diff (type mode only)
  const box = $('#diff-box');
  if (diffData && !selfAssess) {
    box.hidden = false;
    $('#diff-yours').innerHTML = diffData.yHtml || '<b class="w-extra">(nothing)</b>';
    $('#diff-goal').innerHTML = diffData.gHtml;
  } else {
    box.hidden = true;
  }

  if (S.answer === 'type' && it.m !== 'pron') {
    const inp = $('#type-in');
    inp.readOnly = true;
    inp.classList.add(diffData.ok ? 'done-ok' : 'done-bad');
    setNext(true);
    $('#btn-next-top').focus();   // top button: no scrolling down
  } else {
    $('#grade-row').hidden = false;
  }
}

function checkTyped() {
  if (S.checked) return next();
  const it = cur();
  const raw = $('#type-in').value;
  const norm = it.m === 'sentence' ? normSent : normWord;   // meaning answer is a single word
  const ok = norm(raw) === norm(it.t) && norm(it.t).length > 0;
  const d = renderDiff(it, raw);
  d.ok = ok;
  reveal(d, false);
  grade(ok);
}

function grade(ok) {
  const it = cur();
  const key = it.m + '|' + it.t;
  const item = { m: it.m, t: it.t, i: it.i, p: it.p, g: it.g, fm: it.fm || [], w: it.w, ex: it.ex || [] };
  if (ok) {
    S.right++;
    delete tricky[key];
  } else {
    S.wrong++;
    S.missed.push(it);
    tricky[key] = item;
    const keys = Object.keys(tricky);
    if (keys.length > 300) delete tricky[keys[0]];
  }
  srsTouch(key, item, ok);        // spaced review: when this word comes back
  stats.total++;
  if (ok) stats.right++;
  logPracticeDay();
  save(TRICKY_KEY, tricky);
  save(STATS_KEY, stats);
  $('#sc-ok').textContent = `✓ ${S.right}`;
  $('#sc-bad').textContent = `✗ ${S.wrong}`;
}

function next() {
  if (S.i + 1 >= S.queue.length) return results();
  S.i++;
  loadCard();
}

/* ── results ───────────────────────────────────────────────── */

function results() {
  speechSynthesis?.cancel?.();
  const total = S.queue.length;
  const pct = total ? Math.round((S.right / total) * 100) : 0;
  show('results');
  $('#res-ring').style.background =
    `conic-gradient(var(--teal) ${pct}%, var(--line) ${pct}%)`;
  $('#res-pct').textContent = pct + '%';
  $('#res-sub').textContent =
    `${S.right} right · ${S.wrong} to review · ${total} item${total === 1 ? '' : 's'}`;
  $('#res-title').textContent =
    pct === 100 ? 'Flawless!' : pct >= 70 ? 'Great work!' : 'Good practice!';

  const wrap = $('#res-missed-wrap');
  if (S.missed.length) {
    wrap.hidden = false;
    $('#missed-list').innerHTML = S.missed
      .map((it, idx) => {
        // full meaning: the sense that was on the card in meaning mode, else the first one
        const sense = it.m === 'meaning'
          ? promptMeanings(it)[(it.mi ?? 0) % promptMeanings(it).length]
          : meaningsOf(it)[0];
        const gloss = sense && sense[0] ? `<small>${esc(fullTextOf(sense))}</small>` : '';
        const hb = it.hint ? '<span class="mi-hint">hint</span>' : '';
        return `<div class="missed-item">
          <button class="mi-play" data-play="${idx}" title="Play" aria-label="Play">
            <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
          </button>
          <div class="mi-txt"><b>${esc(it.t)}</b>${gloss}</div>${hb}
        </div>`;
      })
      .join('');
  } else {
    wrap.hidden = true;
  }
}

/* ── screens + theme ───────────────────────────────────────── */

function show(name) {
  ['home', 'practice', 'results'].forEach((s) => {
    $(`#screen-${s}`).hidden = s !== name;
  });
  window.scrollTo(0, 0);
}

function bindTheme() {
  const apply = (t) => document.documentElement.classList.toggle('dark', t === 'dark');
  apply(load(THEME_KEY, 'light'));
  $('#btn-theme').addEventListener('click', () => {
    const dark = !document.documentElement.classList.contains('dark');
    apply(dark ? 'dark' : 'light');
    save(THEME_KEY, dark ? 'dark' : 'light');
  });
}

/* ── practice events ───────────────────────────────────────── */

function bindPractice() {
  $('#btn-back').addEventListener('click', () => { speechSynthesis?.cancel?.(); renderHome(); show('home'); });
  $('#btn-play').addEventListener('click', play);
  $('#btn-slow').addEventListener('click', () => speak(promptOf(cur()), Math.max(0.4, S.rate * 0.55)));
  $('#btn-hint').addEventListener('click', showHint);
  $('#btn-other').addEventListener('click', otherMeaning);
  $('#btn-cloze').addEventListener('click', showCloze);

  $('#btn-check').addEventListener('click', checkTyped);
  $('#type-in').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); checkTyped(); }
  });
  $('#type-in').addEventListener('input', (e) => autoGrow(e.target));
  $('#btn-clear').addEventListener('click', () => {
    const inp = $('#type-in');
    inp.value = '';
    autoGrow(inp);
    if (!inp.readOnly) inp.focus();
  });

  $('#btn-reveal').addEventListener('click', () => reveal(null, true));
  $('#reveal-ex').addEventListener('click', () => {
    const s = $('#reveal-ex-text').textContent.replace(/^example · tap to hear/, '').trim();
    speak(s || cur().t, S.rate * 0.95);
  });
  $('#btn-right').addEventListener('click', () => { grade(true); afterSelf(); });
  $('#btn-wrong').addEventListener('click', () => { grade(false); afterSelf(); });
  $('#btn-next').addEventListener('click', next);
  $('#btn-next-top').addEventListener('click', next);

  // global keys (only when no interactive element is focused)
  document.addEventListener('keydown', (e) => {
    if ($('#screen-practice').hidden || $('#screen-results').hidden === false) return;
    if (!$('#voice-modal').hidden) return;   // voice picker is open
    const t = e.target;
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.closest('button')) return;
    const k = e.key.toLowerCase();
    if (k === ' ' || k === 'enter') { e.preventDefault(); play(); }
    if (k === 's') speak(promptOf(cur()), Math.max(0.4, S.rate * 0.55));
    if (k === 'h') showHint();
    if (k === 'm' && cur().m === 'meaning') otherMeaning();
    if (k === 'e' && cur().m === 'meaning') showCloze();
    // book-mode self grade (also pronounce mode, which is always self-graded)
    if ((S.answer === 'book' || cur().m === 'pron') && S.checked) {
      if (e.key === '1') $('#btn-right').click();
      if (e.key === '2') $('#btn-wrong').click();
    }
  });

  // results
  $('#missed-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-play]');
    if (!b) return;
    const it = S.missed[+b.dataset.play];
    if (it) speak(it.t, S.rate, VOICE);   // review with your base voice
  });
  $('#btn-again').addEventListener('click', () => {
    S.queue = S.missed.map((it) => ({ ...it, hint: false }));
    S.i = 0; S.right = 0; S.wrong = 0; S.missed = [];
    S.review = true;
    show('practice');
    loadCard();
  });
  $('#btn-newsession').addEventListener('click', () => { renderHome(); show('home'); });
  $('#btn-home').addEventListener('click', () => { renderHome(); show('home'); });
}

function afterSelf() {
  $('#grade-row').hidden = true;
  setNext(true);
  $('#verdict').className = S.lastSelfOk ? 'verdict ok' : 'verdict bad';
  $('#btn-next-top').focus();
}

/* patch grade() to remember self-assessment for afterSelf */
const _grade = grade;
grade = function (ok) { S.lastSelfOk = ok; _grade(ok); };

/* ── boot ──────────────────────────────────────────────────── */

bindTheme();
bindHome();
bindPractice();
bindVoiceModal();
renderHome();
show('home');

// speech setup
if ('speechSynthesis' in window) {
  loadVoices();
  speechSynthesis.onvoiceschanged = loadVoices;
} else {
  const b = document.createElement('div');
  b.className = 'no-speech';
  b.textContent = '⚠ This browser has no speech synthesis — try Chrome or Edge to hear the words.';
  $('#screen-home .hero').after(b);
}
})();
