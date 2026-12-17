/* ════════════════════════════════════════════════════════════════
   ContextBot 🎧 — hear Master Vocab words inside real YouTube clips
   data:   window.CB (built by build_context_bot.py from Master Vocab, the
           400 Phrasal Verbs, the 200 Common Irregular Verbs and the
           V1·V2·V3 verb book)
   player: the YouGlish widget API — https://youglish.com/public/emb/widget.js
           (YouGlish blocks a plain <iframe> of its /pronounce pages, the
           widget is the supported way to embed and drive it.)

   The "bot" is a queue of words and a clock. For every word it loads
   YouGlish, lets the clips play one after another, and moves on to the
   next word when the word's time is over. The time comes from the word's
   usage category in Master Vocab (Active 10 · Passive 5 · Recognition 3
   minutes) or is one number for every word.

   A verb is found in every form it takes — "woke up", "waking up" and
   "wake me up" all find "wake up" — in the search and among your own
   words (see "every form of a verb" below).
   ════════════════════════════════════════════════════════════════ */
(() => {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const CB = window.CB || { meta: { counts: {} }, words: {} };

  const STATS_KEY = 'contextBot-v1';
  const HEARD_KEY = 'contextBot.heard.v1';
  const SET_KEY = 'contextBot.set.v1';
  const THEME_KEY = 'writeRight.theme';          // shared with the hub

  const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'EXTRA', 'PV', 'IRR'].filter((k) => CB.words[k]);   // PV: the phrasal verbs · IRR: the common irregular verbs
  const AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const CAT = {
    A: { name: 'Active', hint: 'use it — learn it fully and use it this week' },
    P: { name: 'Passive', hint: 'skim it — read the meaning and move on' },
    R: { name: 'Recognition', hint: 'know it — understand it quickly when you read or hear it' },
  };
  const DEFAULT_MIN = { A: 10, P: 5, R: 3, U: 5 };   // minutes per word; U = word that is not in the book
  const DEFAULT_CTX = { pre: 4, post: 8 };          // seconds of context before the word's caption / at most after it
  const CTX_MAX = { pre: 15, post: 20 };            // the most the two fields take
  /* a caption that ends a sentence: sentence punctuation at its end — but not a number ("15."), a single
     capital ("U.S.") or a common abbreviation ("e.g.", "Dr."): none of those ends anything. YouGlish cuts long
     captions and ends them with "…"; those say nothing about the sentence, so they do not count either. */
  const SENTENCE_END = /[.!?]["')\]”’]*$/;
  const NOT_AN_END = /(?:^|\W)(?:[A-Z]|\d+|e\.g|i\.e|etc|vs|mr|mrs|ms|dr|prof|inc|ltd|co|st|a\.m|p\.m|u\.s|u\.k)\.$/i;
  function endsSentence(text) {
    const t = String(text).trim();
    if (!SENTENCE_END.test(t)) return false;
    if (/[!?]["')\]”’]*$/.test(t)) return true;       // ! and ? always end a sentence
    return !NOT_AN_END.test(t);
  }
  const ACCENTS = { all: '', us: 'us', uk: 'uk', aus: 'aus' };
  /* the player: the YouGlish settings an embedded player can be given (YouGlish's own settings page cannot
     reach a player inside another site). The same lists as YouGlish: quality default / low / medium / high,
     backward duration 1–60 s; caption size from 10 px. */
  const DEFAULT_PLAYER = { capSize: 24, capColor: '#2b3a4a', markColor: '#ffff00', quality: 'default', backSec: 5, loadMax: 5, autoPlay: true, videoInfo: false, restricted: true, random: false };
  const CAP_COLOR_DARK = '#d5deea';                 // the caption colour on the dark theme while it is still the default
  const BACK_STEPS = [1, 2, 3, 4, 5, 10, 15, 30, 40, 60];
  const QUALITIES = ['default', 'small', 'medium', 'highres'];   // as YouGlish names them: Default / Low / Medium / High
  const RANDOM_SPAN = 10;                          // "Random Result": the start clip is drawn from the first ten results (one page of YouGlish's)
  const YG_SRC = 'https://youglish.com/public/emb/widget.js';
  const CLIP_GAP = 700;          // a short breath between two clips, ms
  const POST_LINE_MS = 6000;      // Smart, context after the word: once the time is up, the line being spoken plays out — at most this long more
  const PICK_MAX = 400;          // word-picker rows shown at once
  /* YouGlish widget parts: caption · speed · dictionary (click a word in the caption) · all captions.
     Its own button row is left out on purpose — the page's transport bar does that job with the shortcuts shown. */
  const YG_COMPONENTS = 8 | 16 | 128 | 8192;

  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } };
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const shuffleArr = (a) => {
    const r = [...a];
    for (let i = r.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [r[i], r[j]] = [r[j], r[i]];
    }
    return r;
  };
  const todayStr = () => new Date().toISOString().slice(0, 10);
  const fmtClock = (ms) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  function fmtDur(min) {
    min = Math.round(min);
    if (min < 1) return 'under a minute';
    if (min < 60) return `${min} min`;
    const h = Math.floor(min / 60), m = min % 60;
    return m ? `${h} h ${m} min` : `${h} h`;
  }

  /* ── settings (remembered between visits) ─────────────────── */

  const set0 = load(SET_KEY, {});
  const lvSaved = Array.isArray(set0.levels);                 // saved as [] = every level switched off on purpose
  const lv0 = lvSaved ? set0.levels.filter((l) => LEVELS.includes(l)) : [];
  const S = {
    levels: new Set(lvSaved ? lv0 : [LEVELS[0]]),           // every level may be off: then only your own words play
    letters: new Set(Array.isArray(set0.letters) ? set0.letters : []),
    cats: new Set(Array.isArray(set0.cats) && set0.cats.length ? set0.cats : ['A', 'P', 'R']),
    src: set0.src === 'pick' ? 'pick' : 'all',            // all matching words, or words I pick
    picked: new Set(Array.isArray(set0.picked) ? set0.picked : []),
    own: Array.isArray(set0.own) ? set0.own.filter((x) => typeof x === 'string' && x) : (Array.isArray(set0.custom) ? set0.custom.filter((x) => typeof x === 'string' && x) : []),   // your own words and phrases — always played, first
    unheardOnly: !!set0.unheardOnly,
    timeMode: set0.timeMode === 'same' ? 'same' : 'cat',  // by category, or the same for every word
    min: Object.assign({}, DEFAULT_MIN, set0.min || {}),
    sameMin: Number(set0.sameMin) || DEFAULT_MIN.U,
    len: set0.len === 0 ? 0 : (Number(set0.len) || 10),    // 0 = all
    shuffle: set0.shuffle ?? true,
    accent: ACCENTS.hasOwnProperty(set0.accent) ? set0.accent : 'all',
    replay: [1, 2, 3].includes(Number(set0.replay)) ? Number(set0.replay) : 1,
    // YouGlish settings. "Auto. move to the next result": ON = next video once the word's line is over,
    // OFF = the video plays on.
    after: set0.after === 'play' ? 'play' : 'next',
    autoPlay: set0.autoPlay == null ? DEFAULT_PLAYER.autoPlay : !!set0.autoPlay,           // "Auto play": the player starts each clip by itself
    videoInfo: set0.videoInfo != null ? !!set0.videoInfo : !!set0.videoLink,               // "Show video information"
    restricted: set0.restricted != null ? !!set0.restricted : (set0.safe != null ? !!set0.safe : DEFAULT_PLAYER.restricted),   // "Restricted Mode" (Kid Mode)
    random: !!set0.random,                                                                 // "Random Result": start each word at a random clip
    // context around the word. YouGlish starts every clip at the word's own caption, so a word that opens
    // its caption has no lead-in and one that closes it has no follow-up. YouGlish can start each clip a
    // few seconds earlier by itself ("delay start") — but only if told before the clip loads, and the next
    // caption is not known yet: so every clip starts `ctxPre` seconds earlier. After the word: "smart" plays
    // on until the sentence ends (the captions are cut by time, not by sentences), at most `ctxPost`
    // seconds; "fixed" always plays `ctxPost` seconds on; "off" plays the captions as they come.
    ctxMode: (() => { const m = { auto: 'smart', always: 'fixed' }[set0.ctxMode] || set0.ctxMode; return ['smart', 'fixed', 'off'].includes(m) ? m : 'smart'; })(),
    ctxPre: clampSec(set0.ctxPre, DEFAULT_CTX.pre, 0, CTX_MAX.pre),
    ctxPost: clampSec(set0.ctxPost, DEFAULT_CTX.post, 0, CTX_MAX.post),
    // YouGlish keeps the word's own caption on screen while a clip starts earlier (see "the cover over the
    // player" below): keep the player covered until the caption is the line being spoken again
    cover: set0.cover != null ? !!set0.cover : true,
    // …and at most this long after the video has started, whatever YouGlish reports: its caption is usually
    // right again within 1.3–1.8 s, and waiting longer hides a video that is already playing (0 = wait for it)
    coverMax: set0.coverMax != null && [0, 1, 1.5, 2].includes(Number(set0.coverMax)) ? Number(set0.coverMax) : 1.5,
    // the player (YouGlish settings) …
    capSize: clampSec(set0.capSize, DEFAULT_PLAYER.capSize, 10, 60),
    capColor: hexColor(set0.capColor, DEFAULT_PLAYER.capColor),
    markColor: hexColor(set0.markColor, DEFAULT_PLAYER.markColor),
    quality: QUALITIES.includes(set0.quality) ? set0.quality : DEFAULT_PLAYER.quality,
    backSec: BACK_STEPS.includes(Number(set0.backSec)) ? Number(set0.backSec) : DEFAULT_PLAYER.backSec,
    // a video that has not started after this many seconds is skipped (while Auto play is ON)
    loadMax: clampSec(set0.loadMax, DEFAULT_PLAYER.loadMax, 0, 60),
  };
  for (const k of Object.keys(DEFAULT_MIN)) S.min[k] = Number(S.min[k]) || DEFAULT_MIN[k];

  /* how many seconds earlier than its caption every clip starts */
  const ctxDelay = () => (S.ctxMode === 'off' ? 0 : S.ctxPre);

  /* a whole number of seconds min–max; anything else falls back to the default */
  function clampSec(v, def, min = 0, max = 15) {
    const n = Number(v);
    return v != null && v !== '' && Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : def;
  }
  /* a colour written as #rrggbb, or the default */
  function hexColor(v, def) {
    return /^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? String(v).toLowerCase() : def;
  }

  function persistSet() {
    save(SET_KEY, {
      levels: [...S.levels], letters: [...S.letters], cats: [...S.cats],
      src: S.src, picked: [...S.picked], own: S.own, unheardOnly: S.unheardOnly,
      timeMode: S.timeMode, min: S.min, sameMin: S.sameMin,
      len: S.len, shuffle: S.shuffle, accent: S.accent, replay: S.replay, after: S.after,
      autoPlay: S.autoPlay, videoInfo: S.videoInfo, restricted: S.restricted, random: S.random,
      ctxMode: S.ctxMode, ctxPre: S.ctxPre, ctxPost: S.ctxPost, cover: S.cover, coverMax: S.coverMax,
      capSize: S.capSize, capColor: S.capColor, markColor: S.markColor, quality: S.quality,
      backSec: S.backSec, loadMax: S.loadMax,
    });
  }

  /* ── stats ─────────────────────────────────────────────────── */

  let stats = load(STATS_KEY, { words: 0, secs: 0, days: [] });   // words heard in full, seconds, active days
  let heard = load(HEARD_KEY, {});                                 // "LEVEL|word" -> { n, last }

  function logDay() {
    if (!Array.isArray(stats.days)) stats.days = [];
    if (!stats.days.includes(todayStr())) stats.days.push(todayStr());
  }

  function flushStats() {
    if (B.unsavedSecs >= 1) { stats.secs += Math.round(B.unsavedSecs); B.unsavedSecs = 0; }
    if (B.sessSecs > 0) logDay();
    save(STATS_KEY, stats);
  }

  /* under which key a word is counted as heard: "LEVEL|word" — the book's verb even when you typed
     one of its forms ("woke up" counts for "wake up") — or "?|word" for a word of your own */
  const heardKey = (w) => w.hk || `${w.custom ? '?' : w.lvl}|${w.t}`;

  function markHeard(w) {
    const key = heardKey(w);
    const h = heard[key] || { n: 0, last: '' };
    h.n += 1;
    h.last = todayStr();
    heard[key] = h;
    stats.words += 1;
    save(HEARD_KEY, heard);
  }

  /* ── every form of a verb ─────────────────────────────────────
     A verb is found in all the forms it takes in real English: wake up · wakes up · waking up ·
     woke up · woken up — and a single verb just the same: go · goes · going · went · gone. The
     regular forms are made here; the irregular past and participle come from CB.irr (V1 -> [V2, V3],
     built from the V1·V2·V3 verb book and the 200 common irregular verbs: wake -> woke / waked ·
     waked / woken, spring -> sprang · sprung). A phrasal verb is conjugated in its first word. */
  const IRR = CB.irr || {};
  /* what is typed or written, as one spelling: small letters, one space between words, no hyphen
     ("Well-Being", "over-come" and "overcome" are the same word) */
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/-/g, '');
  /* one vowel, one consonant at the end, as in stop · plan · begin: the consonant may double
     (stopped, planned, beginning). Where English doubles only under stress (travelled, visited),
     both spellings are made — a form nobody types does no harm */
  const MAY_DOUBLE = /[aeiou][bcdfghjklmnpqrstvz]$/;
  const NO_DOUBLE = /[aeiou][aeiou][bcdfghjklmnpqrstvz]$/;
  function regularForms(v) {
    const s = /(s|x|z|ch|sh|o)$/.test(v) ? v + 'es' : /[^aeiou]y$/.test(v) ? v.slice(0, -1) + 'ies' : v + 's';
    const dbl = MAY_DOUBLE.test(v) && !NO_DOUBLE.test(v);
    let ing, ed;
    if (/ie$/.test(v)) ing = [v.slice(0, -2) + 'ying'];              // die → dying
    else if (/[^aeiou]e$/.test(v)) ing = [v.slice(0, -1) + 'ing'];   // make → making
    else if (/c$/.test(v)) ing = [v + 'king'];                       // panic → panicking
    else { ing = [v + 'ing']; if (dbl) ing.push(v + v.slice(-1) + 'ing'); }
    if (/e$/.test(v)) ed = [v + 'd'];
    else if (/[^aeiou]y$/.test(v)) ed = [v.slice(0, -1) + 'ied'];
    else if (/c$/.test(v)) ed = [v + 'ked'];
    else { ed = [v + 'ed']; if (dbl) ed.push(v + v.slice(-1) + 'ed'); }
    return { s: v === 'have' ? 'has' : s, ing, ed };
  }
  /* every form of one verb, its base form first. The verb book gives alternatives as "woke / waked",
     and marks a changed prefix with a hyphen or a space ("over-came", "under went"): one spelling of
     each form is kept */
  function verbForms(v) {
    if (v === 'be') return ['be', 'am', 'is', 'are', 'was', 'were', 'been', 'being'];
    const r = regularForms(v);
    const past = IRR[v] ? IRR[v].flatMap((x) => String(x).split('/').map((y) => y.trim().replace(/\s+/g, ''))) : r.ed;
    const seen = new Set();
    return [v, r.s, ...r.ing, ...past].filter((f) => { const k = norm(f); return !seen.has(k) && seen.add(k); });
  }
  /* the forms of a book entry: a verb's, or a phrasal verb's (conjugated in its first word) —
     nothing for a word that is not a verb (an adverb is not one) */
  function formsOf(w) {
    const isVerb = (w.p || '').split('·').some((x) => { x = x.trim(); return /(^|\s)verb$/.test(x) && !/modal/.test(x); });
    if (!isVerb) return [];
    const T = norm(w.t).split(' ');
    return verbForms(T[0]).map((f) => (T.length > 1 ? `${f} ${T.slice(1).join(' ')}` : f));
  }
  /* what a learner types around a separable phrasal verb: "turn it off", "wake me up", "pick
     someone up" — the object in the middle is not part of the verb. It is dropped after the first
     word, on both sides: in what is typed and in the book's own verbs ("hit it off") */
  const OBJECT = new Set(['me', 'you', 'him', 'her', 'it', 'us', 'them', 'someone', 'somebody', 'something',
    'anyone', 'anybody', 'anything', 'everyone', 'everybody', 'everything',
    'myself', 'yourself', 'himself', 'herself', 'itself', 'ourselves', 'yourselves', 'themselves']);
  function canon(s) {
    const T = norm(s).split(' ').filter(Boolean);
    return T.length > 1 ? [T[0], ...T.slice(1).filter((x) => !OBJECT.has(x))].join(' ') : T.join(' ');
  }

  /* ── word pools ────────────────────────────────────────────── */

  const POOL = {}, BY_KEY = {}, WORD_KEYS = {}, FORM_KEYS = {};
  for (const lvl of LEVELS) {
    POOL[lvl] = (CB.words[lvl] || []).map((w) => {
      const forms = formsOf(w);                 // wake up · wakes up · waking up · woke up · woken up
      return { ...w, lvl, n: norm(w.t), gn: norm(w.g), forms, f: [...new Set([w.t, ...forms].map(canon))] };   // f: what a search may find
    });
    for (const w of POOL[lvl]) {
      const k = `${lvl}|${w.t}`;
      BY_KEY[k] = w;
      (WORD_KEYS[w.n] = WORD_KEYS[w.n] || []).push(k);
      for (const f of w.f) (FORM_KEYS[f] = FORM_KEYS[f] || []).push(k);
    }
  }

  function levelPool() {
    const out = [];
    for (const l of S.levels) out.push(...(POOL[l] || []));
    return out;
  }
  function letterPool() {
    const p = levelPool();
    return S.letters.size ? p.filter((w) => S.letters.has(w.t.charAt(0).toUpperCase())) : p;
  }
  function fullPool() { return letterPool().filter((w) => S.cats.has(w.c)); }

  /* a typed word -> its key in the book (inside the chosen levels when possible). A form of a book
     verb counts as that verb: "woke up", "waking up" and "wake me up" find "wake up", "went" finds "go" */
  function findKey(word) {
    const keys = WORD_KEYS[norm(word)] || FORM_KEYS[canon(word)];
    if (!keys) return null;
    return keys.find((k) => S.levels.has(k.slice(0, k.indexOf('|')))) || keys[0];
  }

  /* the words ticked in the picker whose level is still chosen (a level switched off takes its words out) */
  function pickedInLevels() {
    return [...S.picked].filter((k) => S.levels.has(k.slice(0, k.indexOf('|')))).map((k) => BY_KEY[k]).filter(Boolean);
  }

  function minutesFor(w) {
    if (S.timeMode === 'same') return S.sameMin;
    return S.min[w.c] || S.min.U;
  }

  /* your own words and phrases, as queue items. One that is in the book keeps its level, meaning and
     category (so it gets that category's time); anything else is a word of your own. One typed in
     another form of a book verb ("woke up" for "wake up") takes that verb's meaning, level and
     category, is counted as heard under it — and is played exactly as typed: YouGlish is asked for
     "woke up", so the clips say "woke up". */
  function ownItems() {
    return S.own.map((t) => {
      const k = findKey(t);
      const w = k ? BY_KEY[k] : null;
      return w ? { ...w, base: w.t, t, own: true, hk: k } : { t, g: '', p: '', i: '', c: '', lvl: '', own: true, custom: true };
    });
  }

  /* the words of a session, each with its time: your own words first, then the book's */
  function buildQueue() {
    const seen = new Set();                                   // a word can live in two levels — and in your own list
    const once = (list) => list.filter((w) => {
      const k = w.t.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const order = (list) => (S.shuffle ? shuffleArr(list) : list.slice().sort((a, b) => a.t.localeCompare(b.t)));
    const own = once(order(ownItems()));                      // your own words first …
    let book = S.src === 'pick' ? pickedInLevels() : fullPool();   // … then the book's (none when no level is chosen)
    book = once(order(book));                                 // in the chosen order, minus what is already in
    if (S.len && book.length > S.len) book = book.slice(0, S.len);      // "how many" counts the book's words; your own always play
    return [...own, ...book].map((w) => ({ ...w, min: minutesFor(w) }));
  }

  /* "How many" leaves words out of a session — the numbers, so the page can say so.
     Counted the way buildQueue counts: the book words that match, each once, without the ones that are
     already among your own; take = how many of them "How many" lets in, left = the rest. */
  function bookCut() {
    const own = new Set(ownItems().map((w) => w.t.toLowerCase()));
    const seen = new Set();
    let all = 0;
    for (const w of S.src === 'pick' ? pickedInLevels() : fullPool()) {
      const k = w.t.toLowerCase();
      if (own.has(k) || seen.has(k)) continue;
      seen.add(k);
      all += 1;
    }
    const take = S.len ? Math.min(S.len, all) : all;
    return { all, take, left: all - take, len: S.len };
  }

  /* ── theme (shared with the hub) ───────────────────────────── */

  function readTheme() {
    const t = load(THEME_KEY, null);
    if (t === 'dark' || t === 'light') return t;
    return (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  }
  function applyTheme(t) {
    document.documentElement.classList.toggle('dark', t === 'dark');
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', t === 'dark' ? '#0E1217' : '#EEF3F9');
  }
  function setTheme(t) {
    applyTheme(t);
    save(THEME_KEY, t);
    if (B.active && YGW) rebuildWidget();       // the player is painted with the page colours
  }

  /* ══════════════════════════════════════════════════════════════
     HOME
     ══════════════════════════════════════════════════════════════ */

  function renderDecks() {
    $('#decks').innerHTML = LEVELS.map((k) => {
      const c = CB.meta.counts[k] || { name: k, words: 0 };
      return `<button class="deck" data-lvl="${k}" aria-pressed="${S.levels.has(k)}">
      <div class="dk-lvl">${k}</div>
      <div class="dk-name">${esc(c.name)}</div>
      <div class="dk-meta"><b>${Number(c.words).toLocaleString()}</b> ${esc(c.unit || 'words')}</div>
    </button>`;
    }).join('');
  }

  function renderLetters() {
    const counts = {};
    for (const w of levelPool()) {
      const L = w.t.charAt(0).toUpperCase();
      counts[L] = (counts[L] || 0) + 1;
    }
    /* no level chosen: there are no book words to filter — say so instead of showing empty filters */
    const none = !S.levels.size;
    $('#letters-note').hidden = !none;
    $('#letters-head').hidden = none;
    $('#letters').hidden = none;
    $('#letters').innerHTML =
      `<button class="lt lt-all" data-lt="*" aria-pressed="${!S.letters.size}">ALL</button>` +
      AZ.filter((L) => counts[L]).map((L) =>
        `<button class="lt" data-lt="${L}" aria-pressed="${S.letters.has(L)}">${L}</button>`).join('');
    const n = letterPool().length;
    const sel = S.letters.size ? [...S.letters].sort().join(', ') : 'ALL';
    $('#letters-count').textContent = `${n.toLocaleString()} words · ${sel}`;
  }

  /* the categories of the book's words — switches inside the picker: Active · Passive · Recognition,
     any number on (at least one). They filter what the picker shows, in both of its modes; each switch
     counts the words of its category among the chosen levels and letters */
  function renderCats() {
    const cc = { A: 0, P: 0, R: 0 };
    for (const w of letterPool()) if (cc[w.c] != null) cc[w.c] += 1;
    $('#cats').innerHTML = Object.keys(CAT).map((c) =>
      `<button class="cat" data-cat="${c.toLowerCase()}" aria-pressed="${S.cats.has(c)}" title="${esc(CAT[c].hint)}">
      <span class="dot"></span>${CAT[c].name}<small>${cc[c].toLocaleString()}</small></button>`).join('');
  }

  function renderPicker() {
    const pick = S.src === 'pick';
    $('#picker').hidden = !S.levels.size;                      // no level: there are no book words to pick from
    $$('#src-chips .chip-ch').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.src === S.src)));
    renderCats();
    $('#picker-pick').hidden = !pick;
    $('#picker-all').hidden = pick;
    if (!pick) {
      const n = fullPool().length;
      const take = S.len ? Math.min(S.len, n) : n;
      $('#picker-all').innerHTML = !S.levels.size
        ? ''                                                     // the note under the level cards already says it
        : n
          ? `<b>${n.toLocaleString()}</b> words match — the bot plays <b>${take.toLocaleString()}</b> of them${S.shuffle ? ' in a shuffled order' : ''}.`
          : 'No words match. Choose a level or letters above, or switch a category on.';
    } else {
      renderPickList();
    }
    renderOwn();
    renderEstimate();
  }

  function renderPickList() {
    const q = norm($('#pick-search').value);
    const qc = q.length >= 3 ? canon(q) : '';
    /* the word or its meaning — or any form of it: "woke up", "waking up" and "wake me up" all find
       "wake up", "went" finds "go". A form is looked for from three letters on (every verb has a form
       with an "s" in it). In this order: the word itself · the verb a typed form belongs to ("went"
       before "twenty") · what the word's text matches · what its meaning matches · what only part of
       a form matches */
    const rank = (w) => (!q ? 0 : w.n === q ? 0 : qc && w.f.includes(qc) ? 1 : w.n.includes(q) ? 2 : w.gn.includes(q) ? 3 : qc && w.f.some((f) => f.includes(qc)) ? 4 : -1);
    let list = fullPool().map((w) => ({ w, r: rank(w) })).filter((x) => x.r >= 0);
    if (S.unheardOnly) list = list.filter((x) => !heard[heardKey(x.w)]);
    list.sort((a, b) => a.r - b.r || a.w.t.localeCompare(b.w.t));
    const shown = list.slice(0, PICK_MAX).map((x) => x.w);
    $('#pick-list').innerHTML = shown.map((w) => {
      const k = `${w.lvl}|${w.t}`;
      const h = heard[heardKey(w)];
      /* the whole meaning (the row shows one cut-off line), the topic of a phrasal verb, and a verb's forms */
      const about = [w.topic, w.g, w.forms.length > 1 ? `Forms: ${w.forms.join(' · ')}` : ''].filter(Boolean).join(' — ');
      return `<label class="pick-row" title="${esc(about)}"><input type="checkbox" data-k="${esc(k)}"${S.picked.has(k) ? ' checked' : ''}>
      <b>${esc(w.t)}</b><span class="pr-g">${esc(w.g)}</span>
      <span class="tag ${w.c.toLowerCase()}">${CAT[w.c].name}</span>${h ? `<span class="pr-heard">heard ${h.n}×</span>` : ''}</label>`;
    }).join('') || `<p class="pick-empty">${S.levels.size ? 'No words match. Type another word, or choose another level, letter or category.' : 'No level chosen — there are no book words to tick. Your own words above are all that plays.'}</p>`;
    $('#pick-shown').textContent = list.length > PICK_MAX
      ? `showing ${PICK_MAX} of ${list.length.toLocaleString()} — type to narrow`
      : `${list.length.toLocaleString()} words shown`;
    renderPicked();
  }

  function renderPicked() {
    $('#pick-count').textContent = `${S.picked.size.toLocaleString()} picked`;
    $('#picked-chips').innerHTML =
      [...S.picked].map((k) => (BY_KEY[k] ? `<button class="pk-chip" data-rm="${esc(k)}" title="Remove">${esc(BY_KEY[k].t)} ×</button>` : '')).join('');
    renderEstimate();
  }

  /* your own words and phrases: chips, a count, and where the book knows them */
  function renderOwn() {
    const n = S.own.length;
    $('#own-count').textContent = n ? `${n.toLocaleString()} of your own` : 'none yet';
    $('#btn-own-clear').hidden = !n;
    $('#own-chips').innerHTML = S.own.map((t) => {
      const k = findKey(t);
      /* typed in another form of a book verb ("woke up" for "wake up"): say which verb the book has */
      const base = k && norm(BY_KEY[k].t) !== norm(t) ? ` — the book has it as “${esc(BY_KEY[k].t)}”` : '';
      return `<button class="pk-chip own${k ? '' : ' custom'}" data-own="${esc(t)}" title="${k ? 'In the book: ' + esc(BY_KEY[k].lvl) + ' · ' + esc(CAT[BY_KEY[k].c].name) + base + ' — click to remove' : 'Your own word — click to remove'}">${esc(t)} ×</button>`;
    }).join('');
  }

  function renderTime() {
    $$('#time-chips .chip-ch').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === S.timeMode)));
    $('#time-cat').hidden = S.timeMode !== 'cat';
    $('#time-same').hidden = S.timeMode !== 'same';
    $$('.min-in').forEach((inp) => {
      inp.value = inp.dataset.min === 'same' ? S.sameMin : S.min[inp.dataset.min];
    });
  }

  function renderOpts() {
    $('#len-opts').hidden = !S.levels.size;                    // "how many" limits the book's words — there are none
    $$('#len-chips .chip-ch').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.len) === S.len)));
    $$('#ord-chips .chip-ch').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.shuf === '1') === S.shuffle)));
    $$('#acc-chips .chip-ch').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.acc === S.accent)));
    $$('#rep-chips .chip-ch').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.rep) === S.replay)));
    $$('#ctx-chips .chip-ch').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ctx === S.ctxMode)));
    $$('#ctx-set .sec-in').forEach((inp) => { inp.value = inp.dataset.sec === 'pre' ? S.ctxPre : S.ctxPost; });   // the two context inputs (the player's share the look)
    const name = S.ctxMode === 'smart' ? 'Smart' : S.ctxMode === 'fixed' ? 'Fixed' : 'Off';
    const how = S.ctxMode === 'smart' ? 'every clip opens <b>{pre} s earlier</b> so the word has its lead-in, and plays on <b>until the sentence ends</b> — up to {post} s, and never cutting inside a line'
      : S.ctxMode === 'fixed' ? 'every clip opens <b>{pre} s earlier</b> and plays <b>{post} s on</b> after the word'
        : 'clips play exactly as YouGlish shows them';
    $('#ctx-note').innerHTML = `${name}: ${how}`.replace('{pre}', S.ctxPre).replace('{post}', S.ctxPost);
    /* the YouGlish switches */
    const switches = [['autoplay-chips', S.autoPlay], ['autonext-chips', S.after === 'next'], ['videoinfo-chips', S.videoInfo], ['restricted-chips', S.restricted], ['random-chips', S.random], ['cover-chips', S.cover]];
    for (const [id, on] of switches) {
      const box = document.getElementById(id);
      box.classList.toggle('off', !on);
      for (const b of box.children) b.setAttribute('aria-pressed', String((b.dataset.on === '1') === on));
    }
    $('#cover-max').value = String(S.coverMax);
    $('#cover-max-note').hidden = !S.cover;        // how long the cover may stay: only the cover's business
    $('#cap-color').value = S.capColor;
    $('#marker-color').value = S.markColor;
    $('#cap-size').value = S.capSize;
    $('#quality').value = S.quality;
    $('#back-sec').value = String(S.backSec);
    $('#load-max').value = S.loadMax;
  }

  function renderEstimate() {
    renderCutNote();
    const own = ownItems();
    /* A → Z: exactly what will play. Shuffle: the cut is random, so those minutes are an average over
       the pool — the number does not jump about on every redraw. */
    if (!S.shuffle) {
      const queue = buildQueue();
      const mins = queue.reduce((s, w) => s + w.min, 0);
      renderEstimateLine(queue.length, mins);
      return;
    }
    const pool = S.src === 'pick' ? pickedInLevels() : fullPool();
    const take = S.len ? Math.min(S.len, pool.length) : pool.length;
    const bookMin = pool.length ? pool.reduce((s, w) => s + minutesFor(w), 0) / pool.length * take : 0;
    renderEstimateLine(take + own.length, bookMin + own.reduce((s, w) => s + minutesFor(w), 0));
  }

  function renderEstimateLine(n, mins) {
    $('#estimate').innerHTML = n
      ? `<b>${n.toLocaleString()}</b> word${n === 1 ? '' : 's'} · about <b>${fmtDur(mins)}</b> of listening`
      : 'Nothing to play yet — type a word above, or choose a level.';
    $('#btn-start').disabled = !n;
  }

  /* under the estimate: "How many" cuts the queue — say so, with both numbers */
  function renderCutNote() {
    const { all, take, left } = bookCut();
    const el = $('#estimate-note');
    el.hidden = !left;
    if (left) {
      el.innerHTML = `Only <b>${take.toLocaleString()}</b> of <b>${all.toLocaleString()}</b> matching words play`
        + ` — “How many” is set to ${S.len}. Tap <b>All</b> to play every one.`;
    }
  }

  function renderHome() {
    renderDecks();
    renderLetters();
    renderPicker();
    renderTime();
    renderOpts();
    renderEstimate();

    const set = new Set(stats.days || []);
    let streak = 0;
    const d = new Date();
    if (!set.has(todayStr())) d.setDate(d.getDate() - 1);
    while (set.has(d.toISOString().slice(0, 10))) { streak++; d.setDate(d.getDate() - 1); }
    $('#stats-n').textContent = Number(stats.words || 0).toLocaleString();
    $('#stats-sub').textContent = stats.words
      ? `${Math.round((stats.secs || 0) / 60)} min${streak >= 1 ? ` · 🔥 ${streak}` : ''}`
      : 'words heard';
  }

  function changed() { persistSet(); renderHome(); }

  /* typed words go in as they are typed (the first letter is kept); pasted ones may bring list bullets */
  function ownWordsFrom(text, pasted) {
    if (!pasted) return String(text || '').split(/[\n,;]+/).map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
    return String(text || '').split(/[\n,;]+/).map((s) => s.trim().replace(/^["'•\-*\d.\s]+/, '').replace(/["']+$/, '').replace(/\s+/g, ' ')).filter(Boolean);
  }
  function addOwnWords(text, pasted) {
    let added = 0;
    for (const raw of ownWordsFrom(text, pasted)) {
      const t = raw.trim().slice(0, 80);
      if (t && !S.own.some((o) => o.toLowerCase() === t.toLowerCase())) { S.own.push(t); added += 1; }
    }
    return added;
  }

  function bindHome() {
    $('#decks').addEventListener('click', (e) => {
      const b = e.target.closest('[data-lvl]');
      if (!b) return;
      const k = b.dataset.lvl;
      S.levels.has(k) ? S.levels.delete(k) : S.levels.add(k);   // every level may be off: then only your own words play
      changed();
    });

    $('#letters').addEventListener('click', (e) => {
      const b = e.target.closest('[data-lt]');
      if (!b) return;
      const k = b.dataset.lt;
      if (k === '*') S.letters.clear(); else S.letters.has(k) ? S.letters.delete(k) : S.letters.add(k);
      changed();
    });

    $('#cats').addEventListener('click', (e) => {
      const b = e.target.closest('[data-cat]');
      if (!b) return;
      const k = b.dataset.cat.toUpperCase();
      if (S.cats.has(k) && S.cats.size === 1) return;             // keep at least one category
      S.cats.has(k) ? S.cats.delete(k) : S.cats.add(k);
      changed();
    });

    $('#src-chips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-src]');
      if (!b) return;
      S.src = b.dataset.src;
      changed();
    });

    $('#pick-search').addEventListener('input', renderPickList);
    $('#pick-unheard').addEventListener('change', (e) => { S.unheardOnly = e.target.checked; changed(); });
    $('#pick-list').addEventListener('change', (e) => {
      const k = e.target.dataset.k;
      if (!k) return;
      e.target.checked ? S.picked.add(k) : S.picked.delete(k);
      renderPicked();
      persistSet();
    });

    $('#btn-pick-all').addEventListener('click', () => {
      $$('#pick-list .pick-row input').forEach((inp) => S.picked.add(inp.dataset.k));
      changed();
    });
    $('#btn-pick-none').addEventListener('click', () => { S.picked.clear(); changed(); });

    /* your own words and phrases: typed (Enter or Add), pasted in bulk, removed with the × on a chip */
    $('#own-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = $('#own-in');
      const n = addOwnWords(inp.value, false);
      inp.value = '';
      changed();
      inp.placeholder = n ? 'Type a word or a phrase — adapt, take off — and press Enter' : 'Already in your list — type another word or phrase';
      inp.focus();
    });
    $('#btn-pick-paste').addEventListener('click', () => {
      const box = $('#paste-box');
      box.hidden = !box.hidden;
      if (!box.hidden) $('#paste-in').focus();
    });
    $('#btn-paste-add').addEventListener('click', () => {
      const inp = $('#paste-in');
      const n = addOwnWords(inp.value, true);
      inp.value = '';
      changed();
      if (!n) inp.placeholder = 'No new words found — type words like: adapt, improve, take off';
    });
    $('#own-chips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-own]');
      if (!b) return;
      S.own = S.own.filter((t) => t !== b.dataset.own);
      changed();
    });
    $('#btn-own-clear').addEventListener('click', () => { S.own = []; changed(); });

    $('#picked-chips').addEventListener('click', (e) => {
      const rm = e.target.closest('[data-rm]');
      if (!rm) return;
      S.picked.delete(rm.dataset.rm);
      changed();
    });

    $('#time-chips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-mode]');
      if (!b) return;
      S.timeMode = b.dataset.mode;
      changed();
    });
    $$('.min-in').forEach((inp) => inp.addEventListener('change', () => {
      const key = inp.dataset.min;
      const def = key === 'same' ? DEFAULT_MIN.U : DEFAULT_MIN[key];
      const raw = Number(inp.value);
      const v = Number.isFinite(raw) && raw > 0 ? Math.max(1, Math.min(120, Math.round(raw))) : def;   // empty = back to the default
      if (key === 'same') S.sameMin = v; else S.min[key] = v;
      changed();
    }));

    const chipRow = (id, on) => $(id).addEventListener('click', (e) => {
      const b = e.target.closest('.chip-ch');
      if (b) on(b.dataset);
    });
    chipRow('#len-chips', (d) => { S.len = Number(d.len); changed(); });
    chipRow('#ord-chips', (d) => { S.shuffle = d.shuf === '1'; changed(); });
    chipRow('#acc-chips', (d) => { S.accent = d.acc; changed(); });
    chipRow('#rep-chips', (d) => { S.replay = Number(d.rep); changed(); });
    chipRow('#ctx-chips', (d) => { S.ctxMode = d.ctx; changed(); });
    $$('#ctx-set .sec-in').forEach((inp) => inp.addEventListener('change', () => {   // the two context inputs (the player's inputs share the look)
      const key = inp.dataset.sec;                                 // 'pre' | 'post'
      S[key === 'pre' ? 'ctxPre' : 'ctxPost'] = clampSec(inp.value, DEFAULT_CTX[key], 0, CTX_MAX[key]);
      changed();
    }));
    /* the YouGlish switches */
    chipRow('#autoplay-chips', (d) => { S.autoPlay = d.on === '1'; changed(); });
    chipRow('#autonext-chips', (d) => { S.after = d.on === '1' ? 'next' : 'play'; changed(); });
    chipRow('#videoinfo-chips', (d) => { S.videoInfo = d.on === '1'; changed(); });
    chipRow('#restricted-chips', (d) => { S.restricted = d.on === '1'; changed(); });
    chipRow('#random-chips', (d) => { S.random = d.on === '1'; changed(); });
    chipRow('#cover-chips', (d) => { S.cover = d.on === '1'; changed(); });
    $('#cover-max').addEventListener('change', (e) => { S.coverMax = [0, 1, 1.5, 2].includes(Number(e.target.value)) ? Number(e.target.value) : 1.5; changed(); });
    /* captions, quality, the back/forward duration, slow videos */
    $('#cap-color').addEventListener('input', (e) => { S.capColor = hexColor(e.target.value, S.capColor); persistSet(); });
    $('#marker-color').addEventListener('input', (e) => { S.markColor = hexColor(e.target.value, S.markColor); persistSet(); });
    $('#cap-size').addEventListener('change', (e) => { S.capSize = clampSec(e.target.value, DEFAULT_PLAYER.capSize, 10, 60); changed(); });
    $('#quality').addEventListener('change', (e) => { S.quality = QUALITIES.includes(e.target.value) ? e.target.value : DEFAULT_PLAYER.quality; changed(); });
    $('#back-sec').addEventListener('change', (e) => { S.backSec = BACK_STEPS.includes(Number(e.target.value)) ? Number(e.target.value) : DEFAULT_PLAYER.backSec; changed(); });
    $('#load-max').addEventListener('change', (e) => { S.loadMax = clampSec(e.target.value, DEFAULT_PLAYER.loadMax, 0, 60); changed(); });

    $('#btn-start').addEventListener('click', () => startSession());
    $('#btn-theme').addEventListener('click', () => setTheme(document.documentElement.classList.contains('dark') ? 'light' : 'dark'));
  }

  /* ══════════════════════════════════════════════════════════════
     SESSION — the bot
     ══════════════════════════════════════════════════════════════ */

  const B = {
    active: false,
    queue: [], i: -1,
    cover: null, coverUntil: 0, coverFlashUntil: 0, coverSec: 0, replaySoon: false, coverPending: false, coverSeq: 0,   // the cover over the player: 'lead' | 'seek' · the moment a timer takes it down · the flash of the word's line that follows a replay · a replay is half a second away · its uncovering is scheduled (the number of the scheduled one)
    queryLine: '', queryMarked: '',   // the word's caption as the cover shows it — the line that comes next: plain, and with YouGlish's marks around the word
    cut: null,                       // { all, take, left }: the book words that matched when the session began, how many
    // of them "How many" let in — for "Up next · 20 of 97 words"
    running: false,                 // the clock of the current word is running
    wordEnd: 0, wordLeft: 0, wordTotal: 0,
    counted: false,                 // the current word's seconds are already in the session total
    done: new Set(), left: [],      // words heard in full (queue index) · words left before their time was over
    clips: 0, sessSecs: 0, unsavedSecs: 0,
    track: 0, total: 0,             // YouGlish: current video, videos found for the word
    views: 0,                       // how many times the word was heard in the current clip
    sawQuery: false, inQuery: false, // the caption with the word was shown on this clip / is on screen now
    queryCapId: null,               // YouGlish's id of the caption with the word
    lastConsumed: 0,
    // context around the word
    delayOn: 0,                     // seconds earlier than its caption the current clip was started
    inLead: false, leadUntil: 0, leftDuringLead: false,   // the clip opened on the caption before the word: that one is not "the clip is over"
    posDone: false, needPost: false, // decided once per clip from the word's caption
    postRolling: false, sentenceDone: false, postOver: false, postTimer: null,   // playing on after the word … until the sentence-ending caption is over · the time is up: the next line is the last · the timer that says so
    fresh: false, pendingOrder: false,   // the player was just built · it still has to be told "start earlier" once it reports in
    seekGuardUntil: 0, deferredFinish: false,   // just seeked backwards by hand: the word's caption went away on purpose
    state: -1, everPlayed: false, clipPlayed: false, playKicks: 0, lastProgressAt: 0, stuckTries: 0, failedClips: 0, botPauseAt: 0, videoChangedAt: 0,
    nextTimer: null, pauseTimer: null, kickTimer: null, timers: new Set(),
    sid: 0,                         // the number of the current session: an answer that comes late belongs to an older one
    pausedAt: 0, pauseSeenAt: 0, held: false,   // you paused with the app (ms) · the player has reported a pause since then · a clip slipped past that pause and is waiting for your Play
    // a video that takes too long to start is skipped
    loadTimer: null, loadSkips: 0, playedOnce: false,   // … each further slow video in a row gets more time …
    videoId: '',                    // the YouTube id of the current video (for its title and link)
    randomLeft: 0,                  // "Random Result": clips still to jump over at the start of this word
    playerReady: false,             // YouGlish has reported its player ready: only from then on does it take "next clip"
    infoTimer: null,                // the title of the clip on screen is asked for once the clips stop changing
  };
  let YGW = null;                   // the YouGlish widget
  let statusTimer = null;

  const cur = () => B.queue[B.i];
  const isDark = () => document.documentElement.classList.contains('dark');

  function show(name) {
    for (const s of ['home', 'session', 'done']) $('#screen-' + s).hidden = s !== name;
    if (window.scrollTo) window.scrollTo(0, 0);
  }

  function soon(fn, ms = 500) {
    const id = setTimeout(() => { B.timers.delete(id); fn(); }, ms);
    B.timers.add(id);
    return id;
  }
  function clearSoon() { for (const id of B.timers) clearTimeout(id); B.timers.clear(); }
  function cancelNext() { if (B.nextTimer) { clearTimeout(B.nextTimer); B.nextTimer = null; } }
  function cancelPauseCheck() { if (B.pauseTimer) { clearTimeout(B.pauseTimer); B.pauseTimer = null; } }
  function clearKickTimer() { if (B.kickTimer) { clearTimeout(B.kickTimer); B.kickTimer = null; } }
  function scheduleAutoKick(delayMs = 450) {
    clearKickTimer();
    if (!B.active || !S.autoPlay || !B.running || B.pausedAt || B.clipPlayed || !B.playerReady || B.playKicks >= 3 || B.randomLeft > 0) return;
    if (B.state === 1) return;
    B.kickTimer = setTimeout(() => {
      B.kickTimer = null;
      if (!B.active || !YGW || !S.autoPlay || !B.running || B.pausedAt || B.clipPlayed || !B.playerReady || B.playKicks >= 3 || B.randomLeft > 0) return;
      if (B.state === 1) return;
      B.playKicks += 1;
      YGW.play();
      if (B.playKicks < 3) scheduleAutoKick(900 * B.playKicks);
    }, delayMs);
  }
  function touch() { B.lastProgressAt = Date.now(); }

  /* ── YouGlish widget ────────────────────────────────────────── */

  let ygPromise = null;
  function ensureYG() {
    if (window.YG && window.YG.Widget) return Promise.resolve();
    if (ygPromise) return ygPromise;
    ygPromise = new Promise((resolve, reject) => {
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        window.onYouglishAPIReady = null;
        ok ? resolve() : reject(new Error('YouGlish could not be loaded'));
      };
      window.onYouglishAPIReady = () => finish(true);           // called by widget.js once it is ready
      const s = document.createElement('script');
      s.src = YG_SRC;
      s.async = true;
      s.onerror = () => { ygPromise = null; finish(false); };
      document.head.appendChild(s);
      setTimeout(() => { ygPromise = null; finish(false); }, 15000);
    });
    return ygPromise;
  }

  function createWidget() {
    const host = $('#yg-host');
    const dark = isDark();
    host.innerHTML = '';
    const stage = document.createElement('div');
    stage.id = 'yg-stage';
    const wait = document.createElement('div');
    wait.className = 'yg-wait';
    wait.id = 'yg-wait';
    /* the cover over the player, over the player and the loading note alike (see coverUp) */
    const cover = document.createElement('div');
    cover.className = 'yg-cover';
    cover.id = 'yg-cover';
    for (const [tag, id] of [['b', 'yc-kick'], ['q', 'yc-line'], ['small', 'yc-foot']]) {
      const kid = document.createElement(tag);
      kid.id = id;
      cover.appendChild(kid);
    }
    cover.hidden = true;
    host.appendChild(stage);
    host.appendChild(wait);
    host.appendChild(cover);
    /* on the dark theme the caption keeps the page's light colour until you choose one of your own */
    const cap = S.capColor === DEFAULT_PLAYER.capColor && dark ? CAP_COLOR_DARK : S.capColor;
    /* YouGlish replaces #yg-stage with its player iframe and talks to us through the events below */
    YGW = new window.YG.Widget('yg-stage', {
      components: YG_COMPONENTS,
      autoStart: S.autoPlay ? 1 : 0,                 // YouGlish's "Auto play": OFF loads every clip paused
      captionSize: S.capSize,
      backgroundColor: dark ? '171D26' : 'FFFFFF',
      textColor: dark ? 'E8EDF4' : '17222E',
      captionColor: cap.slice(1),
      markerColor: S.markColor.slice(1),
      linkColor: dark ? '7FB3E8' : '2B6CB0',
      panelsBackgroundColor: dark ? '1E2631' : 'F6F9FD',
      restrictionMode: S.restricted ? 1 : 0,        // YouGlish's "Restricted Mode" (Kid Mode)
      videoQuality: S.quality,
      events: {
        onWidgetReady: onWidgetReady,
        onFetchDone: onFetchDone,
        onPlayerReady: onPlayerReady,
        onVideoChange: onVideoChange,
        onCaptionChange: onCaptionChange,
        onCaptionConsumed: onCaptionConsumed,
        onPlayerStateChange: onPlayerStateChange,
        onError: onPlayerError,
      },
    });
    B.fresh = true;                   // a new player: it cannot take the "start earlier" order until it has reported in
    B.playerReady = false;
  }

  /* YouGlish reports its player ready shortly after the first clip was announced. Until then it silently
     ignores "next clip" — so a jump that was asked for earlier is made now. */
  function onPlayerReady() {
    if (!B.active) return;
    touch();
    B.playerReady = true;
    if (!randomJump()) {
      armLoadTimer();
      scheduleAutoKick(450);
    }
  }

  /* The moment a freshly built player reports in (its "widget ready", right after its page is up and
     before it loads the first clip) it can take orders. That is when the first word gets its "start
     earlier": sent before, the order is lost — the player's page is not there to hear it. */
  function onWidgetReady() {
    if (!B.active || !YGW) return;
    touch();
    if (!B.pendingOrder) return;
    B.pendingOrder = false;
    const d = ctxDelay();
    if (d > 0) YGW.setDelayStart(d);
  }

  /* "Random Result": jump at once to the chosen clip (within the results YouGlish has loaded) */
  function randomJump() {
    if (!B.active || !YGW || !(B.randomLeft > 0) || !B.playerReady || !(B.track >= 1)) return false;
    const k = B.randomLeft;
    B.randomLeft = 0;
    setStatus(`Random start: clip ${k + 1} of ${B.total.toLocaleString()}.`);
    for (let n = 0; n < k && YGW; n++) YGW.next();
    return true;
  }

  function destroyWidget() {
    showTapPlay(false);
    coverDown();                                        // the cover lives inside the host that is cleared here
    YGW = null;
    $('#yg-host').innerHTML = '';
  }

  function rebuildWidget() {
    const i = B.i, left = B.wordLeft, total = B.wordTotal, clips = B.clips;
    destroyWidget();
    createWidget();
    startWord(i);                                    // plays again from the first clip of this word …
    B.wordLeft = left; B.wordTotal = total; B.clips = clips;   // … but keeps the word's clock and the clip count
    if (B.running) B.wordEnd = Date.now() + left;
    renderTimer();
  }

  function hideWait() { const w = $('#yg-wait'); if (w) w.hidden = true; }
  function showWait(text) { const w = $('#yg-wait'); if (w) { w.textContent = text; w.hidden = false; } }

  function showLoadError() {
    destroyWidget();
    $('#yg-host').innerHTML = `<div class="yg-err">
    <p>YouGlish could not be loaded. Check your internet connection and try again — the clips play from youglish.com and YouTube.</p>
    <div class="row"><button class="pill" id="btn-retry">Try again</button><button class="pill" id="btn-err-home">Back home</button></div></div>`;
    $('#btn-retry').addEventListener('click', () => startSession(true));
    $('#btn-err-home').addEventListener('click', goHome);
  }

  /* the query word inside a caption: the same word tokens, one after the other
     (punctuation is dropped, so "well-being" matches "well being" and "adapt," matches "adapt") */
  const toks = (s) => String(s || '').toLowerCase().replace(/[\u2019\u2018`]/g, "'").match(/[a-z0-9']+/g) || [];
  function queryIn(text, q) {
    const T = toks(text), Q = toks(q);
    if (!T.length) return true;                        // no caption text to check — trust the event
    outer: for (let i = 0; i + Q.length <= T.length; i++) {
      for (let j = 0; j < Q.length; j++) if (T[i + j] !== Q[j]) continue outer;
      return true;
    }
    return false;
  }
  /* YouGlish sends the caption through escape(): %20, and %uXXXX for non-ASCII letters */
  function decodeCaption(s) {
    s = String(s || '').replace(/%u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
    try { return decodeURIComponent(s); } catch { return s; }
  }
  /* the same caption without YouGlish's marks around the query word ([[[take]]] [[[off]]]) */
  const plainCaption = (text) => String(text).replace(/\[\[\[|\]\]\]/g, '').replace(/\s+/g, ' ').trim();
  /* the caption as HTML, with the query word highlighted where YouGlish's marks are. The text is YouGlish's,
     so it is escaped before the marks are turned into <mark> */
  function lineHtml(marked) {
    return esc(String(marked).replace(/\s+/g, ' ').trim()).replace(/\[\[\[(.+?)\]\]\]/g, '<mark>$1</mark>');
  }

/* context after the word. Smart and Fixed both always play on: the word's own caption says nothing about
   where the sentence ends — YouGlish cuts its captions by time, and the speech-to-text behind them puts a
   full stop wherever it breaks a line (seen live: a word that is the last of its caption, full stop, and
   the sentence goes on in the next line). So the line after the word always plays, and a later line that
   really ends the sentence ends the play-on (onCaptionChange). "Off" plays the captions as they come. */
function needsPost() {
  return S.ctxPost > 0 && S.ctxMode !== 'off';
}

  /* ── YouGlish events ────────────────────────────────────────── */

  function onFetchDone(ev) {
    if (!B.active) return;
    touch();
    hideWait();
    B.total = Number(ev.totalResult != null ? ev.totalResult : ev.total_results) || 0;
    B.track = B.total ? 1 : 0;
    /* "Random Result": YouGlish shuffles on its own server, which an embedded player cannot ask for —
       so the word starts at a random clip among its first RANDOM_SPAN instead of always the first */
    B.randomLeft = S.random && B.total > 1 ? 1 + Math.floor(Math.random() * Math.min(B.total - 1, RANDOM_SPAN - 1)) : 0;
    renderTrack();
    if (!B.total) {
      const i = B.i;
      setStatus(`No videos found for “${cur().t}” — moving on.`, 'warn');
      soon(() => { if (B.active && B.i === i) skipWord('noresult'); }, 1800);
    }
  }

  /* ── the cover over the player ────────────────────────────────
     YouGlish changes its caption only when a line begins. A clip that opens earlier than the word — and
     one you seek back, or replay — starts in the middle of an earlier line, and until a line begins
     YouGlish keeps showing the word's own line: not what is being said. Measured live: the first
     1.3–1.8 s of a 4 s lead-in, 0.5–1.1 s after Back 5 s, and after a replay the whole lead-in, of
     which YouGlish reports nothing at all (it puts the word's line back at once, with an event that looks
     live). So the player stays covered until the caption is right again. YouGlish's first live caption
     says when; where it says nothing a timer does: the lead-in length for a clip that opened earlier (the
     word's line begins then), 3.5 s for a seek. Nothing we can send the player makes it show the line
     that is being spoken — a small nudge and a seek while paused were tried live. */
  const COVER_SEEK_MS = 3500;
  const COVER_FLASH_MS = 700;
  const COVER_GRACE_MS = 400;

  function coverUp(kind, sec, playing) {
    if (!S.cover) { coverDown(); return; }
    B.cover = kind;
    B.coverSec = sec || 0;
    B.coverUntil = 0;
    B.coverPending = false;
    B.coverSeq += 1;                  // whatever was about to take a cover down no longer applies
    if (playing) coverArm();          // a seek or a replay in a running clip: the clock starts now; a new clip: when it plays
    renderCover();
  }

  /* the latest moment for the cover when YouGlish reports nothing (called once per cover) */
  function coverArm() {
    if (B.cover && !B.coverUntil) B.coverUntil = Date.now() + coverCap();
  }

  /* how long the cover may stay once the video plays, whatever YouGlish reports: a clip that opened earlier is
     at the word's own line after its lead-in; a seek lands somewhere unknown — 3.5 s covers every line length
     seen live. And never longer than you want after the video has started: YouGlish's caption is usually right
     again within 1.3–1.8 s, and waiting longer hides a video that is already playing (0 = wait for it) */
  function coverCap() {
    const need = B.cover === 'lead' ? B.delayOn * 1000 + 800 : COVER_SEEK_MS;
    return S.coverMax > 0 ? Math.min(need, S.coverMax * 1000) : need;
  }

  function coverDown() {
    B.cover = null;
    B.coverUntil = 0;
    B.coverPending = false;
    const el = $('#yg-cover');
    if (el) el.hidden = true;
  }

  /* YouGlish announces a caption change a moment before the caption area shows it (measured live: usually
     well under half a second, up to about a second in a throttled browser) — so the cover comes down a
     short moment after the announcement, not on it, or the old line would flash once more */
  function coverDownSoon() {
    if (B.coverPending) return;
    B.coverPending = true;
    const seq = B.coverSeq;
    setTimeout(() => { if (B.cover && B.coverPending && B.coverSeq === seq) coverDown(); }, COVER_GRACE_MS);
  }

  function renderCover() {
    const el = $('#yg-cover');
    if (!el) return;
    if (!B.cover) { el.hidden = true; return; }
    $('#yc-kick').textContent = B.cover === 'seek'
      ? `Back ${B.coverSec} s — context before the word`
      : 'Context before the word';
    el.style.setProperty('--mark', S.markColor);       // the word is highlighted in your own "Word highlight" colour
    $('#yc-line').innerHTML = B.queryMarked ? lineHtml(B.queryMarked) : '';
    $('#yc-foot').textContent = B.queryLine
      ? 'your line — it comes next. The captions are back with the line before it.'
      : 'The captions are back with the line before your word.';
    el.hidden = false;
  }

  /* the play-on after the word ends here: its timer is dropped (a new clip, a new word, a seek) */
  function clearPost() {
    if (B.postTimer) { clearTimeout(B.postTimer); B.postTimer = null; }
    B.postOver = false;
  }

  /* a clip that opens earlier shows the caption before the word first — that is not the clip ending */
  function armLead() {
    B.inLead = B.delayOn > 0;
    B.leadUntil = 0;
    B.leftDuringLead = false;
    B.inQuery = false;
    B.postRolling = false;
    B.sentenceDone = false;
    clearPost();
    if (B.delayOn > 0) coverUp('lead', 0, false); else coverDown();   // the clip opens earlier: YouGlish would show the word's line over the context
  }

  function onVideoChange(ev) {
    if (!B.active) return;
    B.track = Number(ev.trackNumber != null ? ev.trackNumber : ev.track_number) || B.track;
    B.views = 0;
    B.sawQuery = false;
    B.queryCapId = null;
    B.posDone = false; B.needPost = false;
    B.queryLine = ''; B.queryMarked = ''; B.coverFlashUntil = 0; B.replaySoon = false;   // a new clip: its word's line is not known yet, and no replay is pending
    armLead();
    B.deferredFinish = false; B.seekGuardUntil = 0;
    B.lastConsumed = 0;                 // a new clip can be over right away: the "same moment" window starts again
    B.videoChangedAt = Date.now();
    B.state = -1;                       // a new video: nothing is playing until YouGlish says so (the caption it previews now is not "live")
    B.clipPlayed = false;
    B.playKicks = 0;
    cancelPauseCheck();
    clearKickTimer();
    B.leftDuringLead = false;
    B.stuckTries = 0;
    cancelNext();
    clearLoadTimer();
    B.videoId = String(ev.video || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
    touch();
    hideWait();
    renderTrack();
    showVideoInfo();                      // "Show video information": the clip's title and uploader
    if (B.randomLeft > 0 && randomJump()) return;         // …the player is not ready yet: the jump waits for onPlayerReady
    if (!S.autoPlay) {                    // YouGlish's "Auto play" OFF: every clip waits for you
      if (B.running) setRunning(false);
      setStatus('Press Play (Ctrl+Space) to start this clip.', 'stay');
      return;
    }
    armLoadTimer();                       // this video has S.loadMax seconds to start playing
    if (B.playerReady) scheduleAutoKick(700);
  }

  /* ── slow videos ────────────────────────────────────────────── */
  /* A video that has not started S.loadMax seconds after it was asked for is skipped. Each further slow
     video in a row gets one step more time (3 → 6 → 9 → 12 s), so that a slow connection is not skipped
     through forever; the first video that plays starts again from the set time. Before anything has played
     in this session the browser may simply be refusing to autoplay — after two slow ones the bot stops
     skipping and asks you to press Play. */
  function loadLimit() {
    const sec = (!B.playedOnce && B.loadSkips === 0) ? Math.max(S.loadMax, 5) : S.loadMax;
    return sec * 1000 * Math.min(1 + B.loadSkips, 4);
  }

  function armLoadTimer() {
    clearLoadTimer();
    if (!(S.loadMax > 0) || !B.active || !B.running || !YGW) return;
    if (!S.autoPlay) return;                               // clips are not meant to start by themselves
    if (!B.playerReady || !(B.track > 0) || B.state === 1) return;   // player not ready / no video asked for yet / already playing
    if (!B.playedOnce && B.loadSkips >= 2) return;
    B.loadTimer = setTimeout(skipSlowVideo, loadLimit());
  }

  function clearLoadTimer() {
    if (B.loadTimer) { clearTimeout(B.loadTimer); B.loadTimer = null; }
  }

  /* phones / iPad: the browser only lets a video start from a real tap. This button calls play() straight from the tap. */
  function showTapPlay(on) {
    const b = $('#tap-play');
    if (b) b.hidden = !on;
  }
  function tapPlay() {
    if (!B.active || !YGW) return;
    B.pausedAt = 0; B.held = false;
    YGW.play();
    setTimeout(() => { if (B.active && YGW && B.state !== 1) YGW.play(); }, 500);
  }

  function skipSlowVideo() {
    B.loadTimer = null;
    if (!B.active || !B.running || !YGW || B.state === 1) return;
    const waited = loadLimit() / 1000;
    B.loadSkips += 1;
    if (!B.playedOnce && B.loadSkips === 1 && B.state === 3) {   // cold first video is actively buffering: give it one more window
      armLoadTimer();
      return;
    }
    if (!B.playedOnce && (B.state !== 3 || B.loadSkips >= 3)) {   // nothing has ever played: autoplay is blocked (phones / iPad)
      setRunning(false);
      showTapPlay(true);
      setStatus('Tap the button under the video, or the play button on the video once — your phone needs it to allow sound.', 'stay');
      return;
    }
    setStatus(`That video took more than ${waited} s to load — trying the next one.`, 'warn');
    B.clips += 1;
    YGW.next();
  }

  /* ── "Show video information": the clip's title and uploader ──── */
  /* YouTube publishes them for any clip (oEmbed), and lets another site read the answer. */
  const videoInfoCache = new Map();                // YouTube id -> { title, author } | null (nothing could be read)
  const ytUrl = (id) => `https://www.youtube.com/watch?v=${id}`;

  function decodeEntities(s) {
    return String(s || '')
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  }

  function showVideoInfo() {
    const box = $('#video-info');
    const id = B.videoId;
    if (!box) return;
    if (B.infoTimer) { clearTimeout(B.infoTimer); B.infoTimer = null; }
    if (!S.videoInfo || !id || !B.active) { box.hidden = true; return; }
    box.hidden = false;
    const link = $('#vi-title');
    const by = $('#vi-by');
    link.href = ytUrl(id);
    const paint = (info) => {
      link.textContent = info ? info.title : 'Watch this video on YouTube ↗';
      by.textContent = info ? info.author : '';
    };
    if (videoInfoCache.has(id)) { paint(videoInfoCache.get(id)); return; }
    link.textContent = '…';
    by.textContent = '';
    const current = () => B.active && B.videoId === id && S.videoInfo;
    /* clips that are jumped over in one go each announce themselves: ask about the one that stays */
    B.infoTimer = setTimeout(() => {
      B.infoTimer = null;
      if (!current()) return;
      fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(ytUrl(id))}&format=json`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => (j && typeof j.title === 'string' ? { title: decodeEntities(j.title), author: decodeEntities(j.author_name || '') } : null))
        .then((info) => { videoInfoCache.set(id, info); if (current()) paint(info); })
        .catch(() => { if (current()) paint(null); });      // no answer (offline, private video): just the link
    }, 250);
  }

  /* YouGlish shows the caption with the word as soon as the clip is loaded (the word wrapped in [[[ ]]);
     while the clip plays it reports every caption that comes on screen. The clip is over when the word's
     caption goes away — the very moment YouGlish's own "auto next" jumps. */
  function onCaptionChange(ev) {
    if (!B.active) return;
    touch();
    const text = decodeCaption(ev.caption);
    /* "live" = on screen because the player is running it. YouGlish previews the word's caption as soon as
       the clip is loaded (with current_time -1 or none) — that one is not live. */
    const t = Number(ev.current_time);
    const live = (Number.isFinite(t) && t >= 0) || B.state === 1 || B.state === 3;
    const isQuery = queryIn(text, cur().t);
    /* the cover comes down the moment YouGlish's caption is the line being spoken again: its first live
       caption. Not on the word's line that YouGlish puts back when a replay rewinds — that one looks
       live, and it is not the moment — and not while a replay is only half a second away. */
    if (B.cover && live && !B.replaySoon && !B.coverPending && !(isQuery && Date.now() < B.coverFlashUntil)) coverDownSoon();
    if (isQuery) {
      B.sawQuery = true;
      B.queryLine = plainCaption(text);
      B.queryMarked = text;
      B.queryCapId = ev.id;
      B.deferredFinish = false;
      if (!B.posDone) {                 // once per clip: decide what comes after the word
        B.needPost = needsPost();
        B.posDone = true;
        renderTrack();
      }
      if (B.cover) renderCover();      // the cover shows the word's line as the line that comes next
      if (live && Date.now() >= B.seekGuardUntil) {
        B.inLead = false;
        B.inQuery = true;
      } else if (!B.inLead) {
        B.inQuery = true;               // previewed at load, and no lead-in is coming: it is the first thing played
      }
    } else if (live && Date.now() >= B.seekGuardUntil) {
      if (B.inLead) { B.leftDuringLead = true; return; }       // the caption before the word — the context we asked for
      if (B.inQuery) {
        B.inQuery = false;
        clipFinished();                 // …which may have started the play-on after the word
      }
      if (B.postRolling) {                                       // playing on after the word (this may be its first caption)
        if (B.sentenceDone || B.postOver) {                      // the sentence ended / the time is up: this line is not part of it
          B.postRolling = false;
          cancelNext();
          autoNextClip(300);
        } else if (endsSentence(text)) {
          B.sentenceDone = true;                                 // this caption ends the sentence: let it finish
        }
      }
    }
  }

  /* onCaptionConsumed — YouGlish sends it, with the caption's id, for the caption before the new one.
     It is not sent for every clip (video #1 of a word, some videos after a seek), so it is a second
     trigger, not the only one — and only the caption with the word itself counts. */
  function onCaptionConsumed(ev) {
    if (!B.active) return;
    touch();
    if (B.queryCapId != null ? String(ev.id) === String(B.queryCapId) : B.sawQuery) clipFinished();
  }

  /* the word has been heard in this clip: one "view" — replay it, or go to the next clip */
  function clipFinished() {
    const t = Date.now();
    if (t < B.seekGuardUntil) { B.deferredFinish = true; return; }   // we just seeked backwards: that was not the word's caption ending
    if (t - B.lastConsumed < 1500) return;                 // the same moment, reported twice
    B.lastConsumed = t;
    B.views += 1;
    if (!B.running || !YGW || S.after === 'play') return;  // "keep playing": the video goes on by itself
    if (B.views < S.replay) {
      B.clips += 1;
      B.replaySoon = true;               // the clip is about to rewind: the cover stays up for it, whatever is reported meanwhile
      armLead();                        // replay() starts again where the clip was loaded — with its lead-in
      B.seekGuardUntil = t + 1200;      // (and first shows the word's caption once before seeking)
      soon(() => {
        B.replaySoon = false;
        if (B.active && YGW) { B.coverFlashUntil = Date.now() + COVER_FLASH_MS; coverUp('lead', 0, true); YGW.replay(); }   // the cover, raised again for the rewind itself
      });
    } else if (B.needPost) {
      B.postRolling = true;             // context after: let the next captions play — until the sentence ends …
      B.postOver = false;
      if (S.ctxMode === 'smart') {
        /* Smart: the time limit is not scissors. When it is reached, the line being spoken plays out first — a
           cut never lands inside a line — and only when nothing follows at all (silence, music) does the hard
           limit act */
        clearTimeout(B.postTimer);
        B.postTimer = setTimeout(() => { B.postTimer = null; B.postOver = true; }, S.ctxPost * 1000);
        autoNextClip(S.ctxPost * 1000 + POST_LINE_MS);
      } else {
        autoNextClip(S.ctxPost * 1000);   // Fixed: exactly this long
      }
    } else {
      autoNextClip(CLIP_GAP);
    }
  }

  /* you ask for more context before the word (Ctrl+Shift+Left): the same call YouGlish makes. The caption
     before the word's shows for a moment, and the word's caption is reported again when it returns. */
  function seekBackForContext(sec) {
    if (!YGW || !(sec > 0)) return;
    cancelNext();
    B.inQuery = false;                   // the word's caption going away now is our own doing …
    B.inLead = false;                    // …from here on only the guard below decides what is "the clip is over"
    B.postRolling = false;
    clearPost();
    B.deferredFinish = false;
    B.seekGuardUntil = Date.now() + sec * 1000 + 500;
    coverUp('seek', sec, B.state === 1);   // YouGlish keeps the caption it had until the next line begins
    B.coverFlashUntil = Date.now() + COVER_FLASH_MS;
    YGW.move(-sec);
    touch();
  }

  function onPlayerStateChange(ev) {
    if (!B.active) return;
    const st = Number(ev.state);
    const was = B.state;
    B.state = st;
    if (st === 1) {                                   // playing
      B.everPlayed = true;
      B.clipPlayed = true;
      B.playedOnce = true;                            // autoplay works from here on: slow videos may be skipped
      showTapPlay(false);
      B.loadSkips = 0;
      clearLoadTimer();
      cancelPauseCheck();
      clearKickTimer();
      touch();
      hideWait();
      /* you paused with the app, and now something plays. Either your pause had taken effect — the player
         reported it — and this is you playing again inside the player: fine. Or a clip that was still loading
         when you paused has started by itself: a pause order cannot reach a video that is not loaded yet.
         That one is stopped, and waits for your Play. */
      if (B.pausedAt && !B.running && YGW) {
        if (!B.held && B.pauseSeenAt >= B.pausedAt) {   // the player's own report may land in the same instant as your press
          B.pausedAt = 0;
        } else {
          B.held = true;
          YGW.pause();
          return;
        }
      }
      if (!B.running) setRunning(true);
      clearStatus();
      if (B.inLead && !B.leadUntil) B.leadUntil = Date.now() + B.delayOn * 1000 + 2500;   // lead-in + YouGlish's caption lag
      if (B.cover && !B.coverUntil) B.coverUntil = Date.now() + coverCap();   // no caption may come: the cover cannot stay for good
    } else if (st === 0) {                            // the clip ended — YouGlish only auto-advances with its own cookie
      clearKickTimer();
      if (B.running && B.everPlayed) autoNextClip();
    } else if (st === 2) {                            // paused: by you, or the split-second pause while a video loads
      if (!B.clipPlayed) {                            // clip has not played yet: never treat initial load/seek pause as a user pause
        if (S.autoPlay && B.running && !B.pausedAt) scheduleAutoKick(250);
        return;
      }
      if (Date.now() - B.videoChangedAt < 1200) return; // …right after a video change it is the player, not you
      if (Date.now() - B.botPauseAt < 3000) return;     // …or the bot pausing the old word at a word change
      B.pauseSeenAt = Date.now();                       // a real pause: the player has one (so a pause of yours took effect)
      if (was !== 2) { cancelPauseCheck(); B.pauseTimer = setTimeout(checkPause, 900); }
    } else if (st === 3) {                            // buffering
      touch();
      if (!B.clipPlayed && S.autoPlay && B.running && !B.pausedAt) scheduleAutoKick(1200);
    } else if (st === 5) {                            // cued: ready to play, kick if autoplay is ON
      touch();
      if (!B.clipPlayed && S.autoPlay && B.running && !B.pausedAt) scheduleAutoKick(200);
    }
  }

  /* a pause that is still there a moment later was made on purpose: the clock stops with it */
  function checkPause() {
    B.pauseTimer = null;
    if (!B.active || B.state !== 2 || !B.running || !B.clipPlayed) return;
    setRunning(false);
    setStatus('Paused — press Play or Ctrl+Space to continue.', 'stay');
  }

  function onPlayerError(ev) {
    if (!B.active) return;
    const code = Number(ev.code);
    if (code === 3) { setStatus('YouGlish is slow to answer — still waiting…'); return; }     // timeout: it keeps loading
    console.warn('[ContextBot] YouGlish player error', code);                                // 1 player · 2 outdated browser · 4 other
    if (code === 2) { setRunning(false); setStatus('This browser cannot run the YouGlish player.', 'warn'); return; }
    B.failedClips += 1;
    if (!B.everPlayed && B.failedClips >= 3) {                 // nothing on YouGlish would play for this word
      setStatus(`No video for “${cur().t}” would play — moving on.`, 'warn');
      const i = B.i;
      soon(() => { if (B.active && B.i === i) skipWord('stuck'); }, 1200);
      return;
    }
    setStatus('That video could not play — trying the next one.', 'warn');
    if (YGW && B.stuckTries < 4) { B.stuckTries += 1; touch(); YGW.next(); }
  }

  /* next clip, once — never twice for the same clip; `delay` lets the following line play for context */
  function autoNextClip(delay) {
    if (!B.active || B.nextTimer) return;
    B.nextTimer = setTimeout(() => {
      B.nextTimer = null;
      if (!B.active || !B.running || !YGW) return;
      B.clips += 1;
      YGW.next();
    }, delay == null ? CLIP_GAP : delay);
  }

  /* ── the clock of a word ────────────────────────────────────── */

  function setRunning(on) {
    if (on === B.running) return;
    if (on) B.wordEnd = Date.now() + B.wordLeft;
    else B.wordLeft = Math.max(0, B.wordEnd - Date.now());
    B.running = on;
    if (on) armLoadTimer(); else clearLoadTimer();   // a video still loading gets its time again / nothing is skipped while paused
    renderPlay();
    renderTimer();
  }

  function tick() {
    if (!B.active || B.i < 0) return;
    const t = Date.now();
    if (B.running) {
      B.wordLeft = Math.max(0, B.wordEnd - t);
      if (B.wordLeft <= 0) { wordDone(); return; }
    }
    renderTimer();
    watchdog();
    const now = Date.now();
    /* YouGlish reported nothing since the cover went up (a replay does that): it comes down by the clock */
    if (B.cover && B.coverUntil && now >= B.coverUntil) coverDown();
    /* the lead-in is long over and the word's caption was never reported again (it was previewed at load
       and is the clip's first caption): from here on it counts as the caption on screen */
    if (B.active && B.inLead && B.leadUntil && now >= B.leadUntil) {
      B.inLead = false;
      if (B.sawQuery) {
        B.inQuery = true;
        if (B.leftDuringLead) clipFinished();       // …and it has been and gone already without being reported
      }
    }
    /* the word's caption ended while we were still inside the seek guard (a very short caption):
       now that the guard is over and the caption is gone, count it */
    if (B.deferredFinish && now >= B.seekGuardUntil && B.active) {
      B.deferredFinish = false;
      if (!B.inQuery) clipFinished();
    }
  }

  /* nothing happening for a long time? nudge the player, then move on */
  function watchdog() {
    if (!B.running || !YGW) return;
    const idle = Date.now() - B.lastProgressAt;
    if (!B.everPlayed) {
      if (idle >= 15000 && !B.loadTimer && B.state !== 1 && B.state !== 3) {   // autoplay was blocked or the word is still loading
        setRunning(false);
        setStatus('The clock starts when the video plays — press Play if it does not start.');
        touch();
      }
      return;
    }
    if (idle < 30000) return;
    touch();
    if (B.stuckTries === 0) { B.stuckTries = 1; setStatus('The clip stopped — trying the next video.', 'warn'); YGW.next(); }
    else if (B.stuckTries === 1) { B.stuckTries = 2; YGW.replay(); }
    else skipWord('stuck');
  }

  /* ── word by word ───────────────────────────────────────────── */

  function startSession(again) {
    const fresh = !(again && B.queue.length);                      // "listen again": the same queue, so the same numbers
    const queue = fresh ? buildQueue() : B.queue.map((w) => ({ ...w, min: minutesFor(w) }));
    if (!queue.length) return;
    if (fresh) B.cut = bookCut();
    B.active = true;
    B.pausedAt = 0; B.pauseSeenAt = 0; B.held = false;   // a session starts with your Start: nothing of yours is pending
    B.queue = queue;
    B.i = -1;
    B.done = new Set();
    B.left = [];
    B.clips = 0;
    B.sessSecs = 0;
    B.unsavedSecs = 0;
    B.counted = true;
    B.everPlayed = false;
    B.clipPlayed = false;
    B.playKicks = 0;
    B.playedOnce = false;                // nothing has played in this session yet: autoplay may still be blocked
    clearLoadTimer();
    clearKickTimer();
    clearStatus();
    show('session');
    $('#sess-n').textContent = queue.length.toLocaleString();
    renderQueueOf();
    $('#tr-back-lab').textContent = `Back ${S.backSec}s`;
    $('#tr-back').title = `Back ${S.backSec} seconds for more context (Ctrl+Shift+Left)`;
    renderPlay();
    showWait('Connecting to YouGlish…');
    const sid = ++B.sid;                     // only the session that asked may act on the answer
    if (window.YG && window.YG.Widget) {
      createWidget();
      startWord(0);
    } else {
      ensureYG()
        .then(() => { if (B.active && B.sid === sid) { createWidget(); startWord(0); } })
        .catch((err) => {
          if (!B.active || B.sid !== sid) return;                     // that session was ended: its answer no longer matters
          console.error('[ContextBot] the session could not start', err);   // never lose the reason
          B.active = false;
          showLoadError();
        });
    }
  }

  function startWord(i) {
    B.i = i;
    const w = cur();
    B.wordTotal = B.wordLeft = Math.round(w.min * 60000);
    B.counted = false;
    B.track = 0; B.total = 0;
    B.views = 0; B.sawQuery = false; B.inQuery = false; B.queryCapId = null; B.lastConsumed = 0;
    B.posDone = false; B.needPost = false; B.postRolling = false; B.sentenceDone = false; clearPost();
    B.inLead = false; B.leadUntil = 0;
    coverDown(); B.coverFlashUntil = 0; B.replaySoon = false;   // a new word: the loading note, not the cover
    B.pausedAt = 0; B.pauseSeenAt = 0; B.held = false;           // …and nothing of your last pause is pending: the new word plays
    B.deferredFinish = false; B.seekGuardUntil = 0;
    B.state = -1; B.everPlayed = false; B.clipPlayed = false; B.playKicks = 0; B.stuckTries = 0; B.failedClips = 0;
    B.loadSkips = 0; B.videoId = '';
    if (B.playedOnce) showTapPlay(false);
    B.randomLeft = 0;
    clearSoon(); cancelNext(); cancelPauseCheck(); clearKickTimer(); clearLoadTimer();
    clearStatus();
    showWait(`Loading “${w.t}”…`);
    renderWord();
    renderQueue();
    renderTrack();
    B.running = false;                 // wind the clock again: its end time is computed from now …
    if (S.autoPlay) setRunning(true);  // … and it runs from the load; with "Auto play" OFF it only runs while you play
    else { renderPlay(); renderTimer(); }
    touch();
    /* a player that has just been built cannot hear the "start earlier" order yet: the first search
       builds it, and the order follows the moment it reports in (onWidgetReady) — before its first clip */
    B.pendingOrder = B.fresh && ctxDelay() > 0;
    B.fresh = false;
    loadWord();
  }

  /* ask YouGlish for the current word. "Start every clip N seconds earlier" is an order the player
     takes only before it loads a clip. A player that is already up (every later word, and the next
     session's words) gets it right here; a freshly built one gets it in onWidgetReady. */
  function loadWord() {
    if (!B.active || !YGW || B.i < 0) return;
    const d = ctxDelay();
    if (d > 0 && !B.pendingOrder) YGW.setDelayStart(d);
    B.delayOn = d;
    touch();
    YGW.fetch(cur().t, 'english', ACCENTS[S.accent]);
    const fr = document.getElementById('fr_yg-stage');
    if (fr) fr.setAttribute('allow', 'autoplay *; fullscreen; microphone; camera');
  }

  /* the seconds of the current word go into the session total exactly once */
  function closeWord() {
    if (!B.active || B.i < 0 || B.counted) return;
    const sec = (B.wordTotal - B.wordLeft) / 1000;
    B.sessSecs += sec;
    B.unsavedSecs += sec;
    B.counted = true;
    flushStats();
  }

  function advance() {
    setRunning(false);
    closeWord();
    clearSoon(); cancelNext(); cancelPauseCheck(); clearKickTimer(); clearLoadTimer();
    if (YGW) { B.botPauseAt = Date.now(); YGW.pause(); }
    if (B.i + 1 >= B.queue.length) return finish();
    startWord(B.i + 1);
  }

  /* the word's time is over */
  function wordDone() {
    B.done.add(B.i);
    markHeard(cur());
    advance();
  }

  function skipWord(why) {                        // 'user' · 'noresult' · 'stuck'
    if (!B.active || B.i < 0) return;
    B.left.push({ t: cur().t, why });
    advance();
  }

  function finish() {
    B.active = false;
    clearSoon(); cancelNext(); cancelPauseCheck(); clearKickTimer(); clearLoadTimer();
    clearStatus();
    if (B.infoTimer) { clearTimeout(B.infoTimer); B.infoTimer = null; }
    $('#video-info').hidden = true;
    if (YGW) YGW.pause();
    destroyWidget();
    renderDone();
    show('done');
  }

  function goHome() {
    setRunning(false);
    closeWord();
    flushStats();
    B.active = false;
    clearSoon(); cancelNext(); cancelPauseCheck(); clearKickTimer(); clearLoadTimer();
    clearStatus();
    if (B.infoTimer) { clearTimeout(B.infoTimer); B.infoTimer = null; }
    $('#video-info').hidden = true;
    if (YGW) YGW.pause();                     // silence first, then take the player off the page
    destroyWidget();
    renderHome();
    show('home');
  }

  /* ── rendering of the session ───────────────────────────────── */

  function renderWord() {
    const w = cur();
    $('#wc-chips').innerHTML =
      (w.lvl ? `<span class="wc-lvl">${esc(w.lvl)}</span>` : '<span class="tag u">my word</span>') +
      (w.c ? `<span class="tag ${w.c.toLowerCase()}" title="${esc(CAT[w.c].hint)}">${CAT[w.c].name} · ${w.min} min</span>` : `<span class="tag u">${w.min} min</span>`);
    $('#wc-word').textContent = w.t;
    /* typed in another form of a book verb ("woke up" for "wake up"): the verb the book has is named */
    $('#wc-ipa').textContent = [w.i, w.p, w.base && norm(w.base) !== norm(w.t) ? `base form: ${w.base}` : ''].filter(Boolean).join(' · ');
    $('#wc-gloss').textContent = w.custom
      ? (/\s/.test(w.t) ? 'A phrase from your own list — listen for it as a whole in the clips.' : 'A word from your own list — listen for it in the clips.')
      : (w.g || '');
  }

  function renderTrack() {
    const parts = [];
    if (B.total) parts.push(`video ${B.track.toLocaleString()} of ${B.total.toLocaleString()}`);
    if (B.delayOn > 0) parts.push(`${B.delayOn} s earlier`);                 // what this clip does for context
    if (B.posDone && B.needPost) parts.push(S.ctxMode === 'smart' ? `till the sentence ends (up to ${S.ctxPost} s)` : `${S.ctxPost} s on`);
    $('#track-info').innerHTML = parts.join('   ·   ');
  }

  function renderTimer() {
    if (!B.active || B.i < 0) return;
    $('#clock').textContent = fmtClock(B.wordLeft);
    $('#word-bar').style.width = `${B.wordTotal ? (B.wordLeft / B.wordTotal) * 100 : 0}%`;
    const done = B.wordTotal ? 1 - B.wordLeft / B.wordTotal : 0;
    $('#bar-fill').style.width = `${(Math.min(1, (B.i + done) / B.queue.length) * 100).toFixed(2)}%`;
    $('#sess-i').textContent = B.i + 1;
  }

  function renderPlay() {
    const paused = !B.running;
    for (const id of ['btn-pause', 'tr-play']) document.getElementById(id).classList.toggle('paused', paused);
    $('#pause-lab').textContent = paused ? 'Play' : 'Pause';
    $('#tr-play-lab').textContent = paused ? 'Play' : 'Pause';
  }

  function renderQueue() {
    const n = B.queue.length;
    const from = Math.max(0, Math.min(B.i - 5, n - 20));
    const to = Math.min(n, from + 20);
    let html = '';
    for (let i = from; i < to; i++) {
      const w = B.queue[i];
      const cls = B.done.has(i) ? 'done' : i === B.i ? 'cur' : '';
      html += `<button class="q-row ${(w.c || 'u').toLowerCase()} ${cls}" data-i="${i}"${i === B.i ? ' aria-current="true"' : ''}>
      <span class="q-n">${B.done.has(i) ? '✓' : i + 1}</span><span>${esc(w.t)}</span><span class="q-dot"></span></button>`;
    }
    $('#queue-list').innerHTML = html;
  }

  /* "Up next · 20 of 97 words" — only when "How many" left matching words out of this session */
  function renderQueueOf() {
    const el = $('#queue-of');
    const cut = B.cut;
    const cutDown = !!(cut && cut.left > 0);
    el.hidden = !cutDown;
    el.textContent = cutDown ? ` · ${cut.take.toLocaleString()} of ${cut.all.toLocaleString()} words` : '';
    el.title = cutDown ? `“How many” is set to ${cut.len}, so ${cut.left.toLocaleString()} of the ${cut.all.toLocaleString()} matching words are not in this session.` : '';
  }

  function setStatus(text, kind) {
    clearTimeout(statusTimer);
    statusTimer = null;
    const el = $('#status');
    el.textContent = text;
    el.classList.toggle('warn', kind === 'warn');
    if (text && kind !== 'stay') statusTimer = setTimeout(() => { if (el.textContent === text) clearStatus(); }, 6000);
  }
  function clearStatus() {
    clearTimeout(statusTimer);
    statusTimer = null;
    $('#status').textContent = '';
    $('#status').classList.remove('warn');
  }

  /* ── transport ──────────────────────────────────────────────── */

  /* your Pause (the button, Ctrl+Space). The player may be between two clips just then, and a pause order
     cannot reach a video that is not loaded yet: the next clip would start by itself. So the pause is
     remembered (B.pausedAt), and onPlayerStateChange stops a clip that slips past it until you press Play.
     Leaving the page is not a pause: the session goes on playing there, by design — you listen while doing
     other things, and closing the tab is what stops it (pagehide silences on the way out). */
  function togglePlay() {
    if (!YGW) return;
    cancelPauseCheck();
    clearKickTimer();
    if (B.running) {
      setRunning(false);
      B.pausedAt = Date.now();
      B.held = false;
      YGW.pause();
      setStatus('Paused — press Play or Ctrl+Space to continue.', 'stay');
    } else {
      clearStatus();
      B.pausedAt = 0;
      B.held = false;
      if (B.everPlayed && B.state === 0) { cancelNext(); B.clips += 1; YGW.next(); }   // at the end of a clip: go to the next one
      else YGW.play();
    }
  }

  function act(name) {
    if (!B.active) return;
    switch (name) {
      case 'toggle': togglePlay(); break;
      case 'back': seekBackForContext(S.backSec); break;     // more context before the word — the bot waits for the word's caption to return
      case 'fwd': if (YGW) { YGW.move(S.backSec); touch(); } break;
      case 'prev': if (YGW) { cancelNext(); B.pausedAt = 0; B.held = false; YGW.previous(); touch(); } break;   // your own choice: play on
      case 'next': if (YGW) { cancelNext(); B.clips += 1; B.pausedAt = 0; B.held = false; YGW.next(); touch(); } break;
      case 'replay': if (YGW) { cancelNext(); B.clips += 1; armLead(); B.seekGuardUntil = Date.now() + 1200; B.coverFlashUntil = Date.now() + COVER_FLASH_MS; coverArm(); YGW.replay(); touch(); } break;
      case 'restart': startWord(B.i); break;
      case 'skip': skipWord('user'); break;
    }
  }

  function onKeyDown(e) {
    if (!B.active || e.altKey) return;
    const t = e.target;
    if (t && t.closest && t.closest('input, textarea, select, [contenteditable]')) return;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey, shift = e.shiftKey;
    let name = null;
    if (ctrl && (k === ' ' || e.code === 'Space')) { if (!e.repeat) name = 'toggle'; }
    else if (ctrl && shift && k === 'ArrowLeft') name = 'back';
    else if (ctrl && shift && k === 'ArrowRight') name = 'fwd';
    else if (ctrl && k === 'ArrowRight') name = 'next';
    else if (ctrl && k === 'ArrowLeft') name = 'prev';
    else if (ctrl && k === 'Enter') name = 'replay';
    else if (ctrl && k === 'ArrowDown') name = 'skip';
    else if (ctrl && k === 'ArrowUp') name = 'restart';
    else if (!ctrl && !shift && (k === ' ' || e.code === 'Space')) { if (!e.repeat) name = 'toggle'; }
    if (!name) return;
    e.preventDefault();
    e.stopPropagation();
    act(name);
  }

  function bindSession() {
    $('#btn-end').addEventListener('click', goHome);
    $('#tap-play').addEventListener('click', tapPlay);
    $('#btn-pause').addEventListener('click', () => act('toggle'));
    $('#tr-play').addEventListener('click', () => act('toggle'));
    $('#tr-back').addEventListener('click', () => act('back'));
    $('#tr-prev').addEventListener('click', () => act('prev'));
    $('#tr-next').addEventListener('click', () => act('next'));
    $('#tr-replay').addEventListener('click', () => act('replay'));
    $('#btn-skip').addEventListener('click', () => act('skip'));
    $('#btn-restart').addEventListener('click', () => act('restart'));
    $('#btn-plus').addEventListener('click', () => {
      if (!B.active || B.i < 0) return;
      B.wordTotal += 60000;
      if (B.running) {                                        // recompute what is left, then add the minute
        B.wordLeft = Math.max(0, B.wordEnd - Date.now()) + 60000;
        B.wordEnd = Date.now() + B.wordLeft;
      } else {
        B.wordLeft += 60000;
      }
      renderTimer();
    });
    $('#queue-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-i]');
      if (!b) return;
      const i = Number(b.dataset.i);
      if (i === B.i) return;
      setRunning(false);
      closeWord();
      startWord(i);
    });
    $('#btn-theme-s').addEventListener('click', () => setTheme(isDark() ? 'light' : 'dark'));
    window.addEventListener('keydown', onKeyDown);
    /* the page going out of sight (another tab, another app) is not a pause: the session goes on playing there,
       by design — you listen while doing other things. Only the clock is brought up to date when you return. */
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
    /* off to another page, or the tab is closing: silence first — and should the browser keep the page in its
       back/forward cache, it comes back paused, not with a clock running over a silent player */
    window.addEventListener('pagehide', () => {
      if (YGW) YGW.pause();
      if (B.active && B.running) { setRunning(false); setStatus('Paused — press Play or Ctrl+Space to continue.', 'stay'); }
    });
    setInterval(tick, 250);
  }

  /* ══════════════════════════════════════════════════════════════
     DONE
     ══════════════════════════════════════════════════════════════ */

  const WHY = { user: 'you moved on', noresult: 'no video found', stuck: 'would not play' };

  function renderDone() {
    const n = B.queue.length, doneN = B.done.size;
    const pct = n ? Math.round((doneN / n) * 100) : 0;
    $('#done-ring').style.setProperty('--p', pct);
    $('#done-pct').textContent = `${pct}%`;
    $('#done-sub').textContent = doneN === n
      ? `You listened to ${n.toLocaleString()} word${n === 1 ? '' : 's'} for ${fmtDur(B.sessSecs / 60)}.`
      : `You listened to ${doneN.toLocaleString()} of ${n.toLocaleString()} words in full, for ${fmtDur(B.sessSecs / 60)}.`;
    $('#dt-words').textContent = doneN.toLocaleString();
    $('#dt-mins').textContent = fmtDur(B.sessSecs / 60);
    $('#dt-clips').textContent = B.clips.toLocaleString();
    const left = $('#done-left');
    left.hidden = !B.left.length;
    if (B.left.length) {
      $('#done-left-head').textContent = `Not finished — ${B.left.length} word${B.left.length === 1 ? '' : 's'}`;
      $('#done-left-list').innerHTML = B.left.map((w) => `<span>${esc(w.t)}<i>${WHY[w.why] || ''}</i></span>`).join('');
    }
  }

  function bindDone() {
    $('#btn-again').addEventListener('click', () => startSession(true));
    $('#btn-home').addEventListener('click', goHome);
  }

  /* ── start ──────────────────────────────────────────────────── */

  applyTheme(readTheme());
  renderHome();
  bindHome();
  bindSession();
  bindDone();
  ensureYG().catch(() => { });
})();