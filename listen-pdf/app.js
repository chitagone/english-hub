/* ListenPDF — hands-free listening from 400 Phrasal Verbs.
   Plays SpeechGen MP3 clips (word, meaning, ex1, ex2) in one continuous queue
   that keeps running in the background. Falls back to browser speech for any
   clip that has not been generated yet, so the page works from day one. */
(function () {
  'use strict';

  const D = window.LP_DATA;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  if (!D || !Array.isArray(D.entries)) return;

  const STORE_KEY = 'listenPdf-v1';
  const THEME_KEY = 'writeRight.theme';
  const KINDS = ['word', 'meaning', 'ex1', 'ex2'];
  const KIND_INDEX = { word: 0, meaning: 1, ex1: 2, ex2: 3 };
  const KIND_LABEL = { word: 'Word', meaning: 'Meaning', ex1: 'Example 1', ex2: 'Example 2' };
  const SPEEDS = [0.75, 1, 1.25, 1.5];
  const VOICE_IDS = ['male', 'female'];
  const PLAYLIST_ROWS = 10;        // rows visible at once in the session playlist (it scrolls for the rest)
  const DEFAULT_SETTINGS = {
    segs: ['word', 'meaning', 'ex1', 'ex2'],
    library: 'all',
    topic: 'all',
    freq: 'all',
    order: 'book',
    repeat: false,
    loop: false,
    speed: 1,
    voice: 'male'
  };

  const S = {
    segs: new Set(DEFAULT_SETTINGS.segs),
    library: 'all',
    topic: 'all',
    voice: 'male',
    freq: 'all',
    order: 'book',
    repeat: false,
    loop: false,
    speed: 1,
    queue: [],
    qIndex: 0,
    stepIndex: 0,
    started: false,
    playing: false,
    finished: false,
    clipMode: 'audio',
    pendingGap: false,
    gapTimer: null,
    loadToken: 0,
    sessionWords: 0,
    sessionStartSecs: 0,
    clockStart: 0,
    clockMinsTimer: null,
    toastTimer: null,
    currentDuration: 0,
    fallbackToken: 0,
    plRows: []
  };

  const audio = new Audio();
  audio.preload = 'auto';
  try { audio.preservesPitch = true; audio.mozPreservesPitch = true; audio.webkitPreservesPitch = true; } catch (_) { }

  /* ───────────────────────── storage & stats ───────────────────────── */

  function loadStore() {
    try {
      const o = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {};
      return {
        words: Number(o.words) || 0,
        secs: Number(o.secs) || 0,
        days: Array.isArray(o.days) ? o.days.filter((d) => typeof d === 'string') : [],
        sessions: Number(o.sessions) || 0,
        cursor: o.cursor && typeof o.cursor === 'object' ? o.cursor : null,
        settings: o.settings && typeof o.settings === 'object' ? o.settings : null
      };
    } catch (_) {
      return { words: 0, secs: 0, days: [], sessions: 0, cursor: null, settings: null };
    }
  }

  let saved = loadStore();

  function saveStore() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(saved)); } catch (_) { }
  }

  function updateStatsUI() {
    $('#stat-words').textContent = Math.round(saved.words).toLocaleString('en-US');
    $('#stat-mins').textContent = Math.max(0, Math.round(saved.secs / 60)).toLocaleString('en-US');
  }

  function flushClock() {
    if (!S.clockStart) return;
    const now = performance.now();
    const dt = Math.max(0, (now - S.clockStart) / 1000);
    S.clockStart = now;
    if (dt > 0 && dt < 120) {
      saved.secs = Math.round((saved.secs + dt) * 10) / 10;
      saveStore();
      updateStatsUI();
    }
  }

  function startClock() {
    if (S.clockStart) return;
    S.clockStart = performance.now();
    if (!S.clockMinsTimer) S.clockMinsTimer = setInterval(flushClock, 5000);
  }

  function stopClock() {
    if (!S.clockStart) return;
    flushClock();
    S.clockStart = 0;
    if (S.clockMinsTimer) { clearInterval(S.clockMinsTimer); S.clockMinsTimer = null; }
    saveStore();
    updateStatsUI();
  }

  function markWordDone() {
    saved.words = (Number(saved.words) || 0) + 1;
    const day = new Date().toISOString().slice(0, 10);
    if (!saved.days.includes(day)) {
      saved.days.push(day);
      if (saved.days.length > 120) saved.days = saved.days.slice(-120);
    }
    S.sessionWords += 1;
    saveStore();
    updateStatsUI();
  }

  /* ───────────────────────── small helpers ───────────────────────── */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function pad3(n) { return String(n).padStart(3, '0'); }

  function textOf(entry, kind) {
    if (!entry) return '';
    if (kind === 'word') return entry.verb || '';
    if (kind === 'meaning') return entry.meaning || '';
    if (kind === 'ex1') return (entry.examples && entry.examples[0]) || '';
    if (kind === 'ex2') return (entry.examples && entry.examples[1]) || '';
    return '';
  }

  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function textOn(hex) {
    const h = String(hex || '#0C7265').replace('#', '');
    const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    const lin = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
    const L = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    const ink = 0.013;
    const cWhite = 1.05 / (L + 0.05);
    const cInk = (L + 0.05) / (ink + 0.05);
    return cWhite >= cInk ? '#FFFFFF' : '#142120';
  }

  function fmtClock(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const m = Math.floor(s / 60);
    return m + ':' + String(s % 60).padStart(2, '0');
  }

  function fmtDurationLong(sec) {
    const s = Math.max(0, Number(sec) || 0);
    if (s < 45) return 'under a minute';
    const mins = Math.round(s / 60);
    if (mins < 60) return mins + ' min';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h + ' h' + (m ? ' ' + m + ' min' : '');
  }

  function estimateClipSeconds(entry, kind) {
    const t = textOf(entry, kind) || '';
    const words = t.split(/\s+/).filter(Boolean).length;
    return Math.max(0.6, words / 2.55 + (kind === 'word' ? 0.35 : 0.55));
  }

  function voiceInfo(id) {
    return (D.voices || []).find((v) => v.id === id) || { id, name: id === 'female' ? 'Female voice' : 'Male voice' };
  }

  function voiceLabel(id) {
    return voiceInfo(id).name || (id === 'female' ? 'Female voice' : 'Male voice');
  }

  function hasAudio(entry, voice, kind) {
    const mask = entry && entry.a && Number(entry.a[voice] || 0);
    return ((mask >> KIND_INDEX[kind]) & 1) === 1;
  }

  function audioPath(entry, kind, voice) {
    return D.audioBase + (voice || S.voice) + '/' + pad3(entry.id) + '_' + kind + '.mp3';
  }

  function clipSeconds(entry, kind) {
    const arr = entry && entry.d && entry.d[S.voice];
    const d = arr ? Number(arr[KIND_INDEX[kind]]) : 0;
    return d > 0 ? d : estimateClipSeconds(entry, kind);
  }

  function hasAudioFor(voice) {
    return !!((D.plan && D.plan.audioByVoice && Number(D.plan.audioByVoice[voice])) ||
      (D.entries || []).some((e) => Number((e.a && e.a[voice]) || 0) > 0));
  }

  function baseKinds(entry) {
    return KINDS.filter((k) => S.segs.has(k) && textOf(entry, k).trim().length > 0);
  }

  function stepsFor(entry) {
    const base = baseKinds(entry);
    if (!base.length) return [];
    return S.repeat ? base.concat(base) : base;
  }

  function currentEntry() { return S.queue[S.qIndex] || null; }

  function currentKind() {
    const e = currentEntry();
    if (!e) return null;
    const steps = stepsFor(e);
    return steps[S.stepIndex] || steps[0] || null;
  }

  function queueKey() {
    return hashStr(JSON.stringify({
      segs: Array.from(S.segs).sort(),
      library: S.library,
      topic: S.topic,
      freq: S.freq,
      order: S.order,
      repeat: S.repeat,
      loop: S.loop,
      ids: S.queue.map((e) => e.id)
    }));
  }

  function categoryById(id) {
    return (D.categories || []).find((c) => c.id === id) || null;
  }

  function countGroup(group) {
    return D.entries.reduce((n, e) => n + (e.group === group ? 1 : 0), 0);
  }

  function topicName() {
    if (S.topic !== 'all') {
      const c = categoryById(S.topic);
      if (c) return c.name;
    }
    if (S.library === 'pv') return '400 Phrasal Verbs';
    if (S.library === 'vocab') return 'Master Vocab A1–C1';
    return 'all books';
  }

  function showToast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(S.toastTimer);
    S.toastTimer = setTimeout(() => { el.hidden = true; }, 3600);
  }

  /* ───────────────────────── settings & queue ───────────────────────── */

  function restoreSettings() {
    const s = saved.settings;
    if (!s) return;
    if (Array.isArray(s.segs)) {
      const valid = s.segs.filter((k) => KINDS.includes(k));
      if (valid.length) S.segs = new Set(valid);
    }
    if (['all', 'pv', 'vocab'].includes(s.library)) S.library = s.library;
    else if (s.topic !== undefined) S.library = 'pv'; // migrate old settings: they only knew the phrasal-verb book
    if (s.freq === 'all' || s.freq === 'very' || s.freq === 'common') S.freq = s.freq;
    if (VOICE_IDS.includes(s.voice)) S.voice = s.voice;
    if (['book', 'shuffle'].includes(s.order)) S.order = s.order;
    S.repeat = !!s.repeat;
    S.loop = !!s.loop;
    if (typeof s.speed === 'number' && s.speed >= 0.5 && s.speed <= 2) S.speed = s.speed;
    // Topic is now a category id ("pv:0" or "vocab:A1"); migrate an old numeric topic.
    let topic = s.topic;
    if (typeof topic === 'number') topic = 'pv:' + topic;
    if (topic === undefined) topic = 'all';
    if (topic === 'all') {
      S.topic = 'all';
    } else {
      const cat = categoryById(topic);
      if (cat && (S.library === 'all' || cat.group === S.library)) S.topic = topic;
      else S.topic = 'all';
    }
    if (S.library === 'all') S.topic = 'all';
  }

  function persistSettings() {
    saved.settings = {
      segs: Array.from(S.segs),
      library: S.library,
      topic: S.topic,
      freq: S.freq,
      order: S.order,
      repeat: S.repeat,
      loop: S.loop,
      speed: S.speed,
      voice: S.voice
    };
    saveStore();
  }

  function rebuildQueue() {
    let list = D.entries.filter((e) => {
      if (S.library !== 'all' && e.group !== S.library) return false;
      if (S.topic !== 'all' && e.cat !== S.topic) return false;
      // Frequency only exists for phrasal verbs; vocabulary words are never removed by it.
      if (S.freq !== 'all' && e.group === 'pv' && e.freq !== S.freq) return false;
      return true;
    });
    if (S.order === 'shuffle') {
      list = list.slice();
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
    }
    S.queue = list;
    S.qIndex = 0;
    S.stepIndex = 0;
  }

  function resumable() {
    const c = saved.cursor;
    if (!c || !c.eid) return null;
    if (c.key !== queueKey()) return null;
    const idx = S.queue.findIndex((e) => e.id === c.eid);
    if (idx < 0) return null;
    const steps = stepsFor(S.queue[idx]);
    if (!steps.length) return null;
    return { idx, step: Math.max(0, Math.min(Number(c.step) || 0, steps.length - 1)) };
  }

  function updateSummary() {
    const q = S.queue;
    let clips = 0;
    let secs = 0;
    for (const e of q) {
      const base = baseKinds(e);
      const mult = S.repeat ? 2 : 1;
      clips += base.length * mult;
      for (const k of base) secs += clipSeconds(e, k) * mult;
    }
    const wordLabel = q.length.toLocaleString('en-US') + ' word' + (q.length === 1 ? '' : 's');
    const clipLabel = clips.toLocaleString('en-US') + ' clip' + (clips === 1 ? '' : 's');
    $('#est-time').textContent = q.length ? fmtDurationLong(secs) : '—';
    $('#est-sub').textContent = q.length ? wordLabel + ' / ' + clipLabel : 'Nothing selected';
    const sum = $('#summary');
    if (!q.length) {
      sum.textContent = 'No words match this mix — try All books or another filter.';
    } else {
      sum.innerHTML = '<b>' + esc(wordLabel) + '</b> from ' + esc(topicName()) + ' &nbsp;·&nbsp; ' + esc(clipLabel) +
        ' &nbsp;·&nbsp; about ' + esc(fmtDurationLong(secs));
    }
    $('#est-sub').setAttribute('aria-label', '');
  }

  function renderLibraryChips() {
    const wrap = $('#library-chips');
    const libs = [
      { id: 'all', label: 'All books', count: D.entries.length },
      { id: 'pv', label: 'Phrasal Verbs', count: countGroup('pv') },
      { id: 'vocab', label: 'A1–C1 Words', count: countGroup('vocab') }
    ];
    wrap.innerHTML = libs.map((l) => (
      '<button type="button" class="chip library' + (S.library === l.id ? ' is-on' : '') +
      '" data-library="' + l.id + '" aria-pressed="' + (S.library === l.id) + '">' +
      esc(l.label) + '<small>' + l.count.toLocaleString('en-US') + '</small></button>'
    )).join('');

    // Frequency makes sense only for phrasal verbs.
    const showFreq = S.library !== 'vocab';
    $('#freq-field').hidden = !showFreq;
    $('#freq-title').textContent = S.library === 'all' ? 'Phrasal-verb frequency' : 'Which verbs';
    $('#freq-sub').textContent = S.library === 'all'
      ? 'A1–C1 words are always included'
      : 'start with the ones you need most';
  }

  function renderTopicChips() {
    const wrap = $('#topic-chips');
    const note = $('#topic-note');
    const title = $('#topic-title');
    const hint = $('#topic-hint');

    if (S.library === 'all') {
      wrap.innerHTML = '';
      wrap.hidden = true;
      note.hidden = false;
      note.textContent = 'All 12 phrasal-verb topics and all five A1–C1 levels are included. Choose Phrasal Verbs or A1–C1 Words above to narrow it down.';
      title.textContent = 'Topic';
      hint.textContent = 'everything is included';
      return;
    }

    wrap.hidden = false;
    note.hidden = true;
    const isVocab = S.library === 'vocab';
    const cats = D.categories.filter((c) => c.group === S.library);
    const groupCount = cats.reduce((n, c) => n + c.count, 0);
    const allLabel = isVocab ? 'All A1–C1 words' : 'All phrasal verbs';
    title.textContent = isVocab ? 'Level' : 'Topic';
    hint.textContent = isVocab ? 'pick one level, or all five' : 'pick one corner of the book, or all of it';
    let html = '<button type="button" class="chip topic' + (S.topic === 'all' ? ' is-on' : '') +
      '" data-topic="all" aria-pressed="' + (S.topic === 'all') + '" style="--tc:var(--teal)">' +
      '<span class="tdot" aria-hidden="true"></span>' + allLabel + '<small>' + groupCount.toLocaleString('en-US') + '</small></button>';
    html += cats.map((c) => (
      '<button type="button" class="chip topic' + (S.topic === c.id ? ' is-on' : '') +
      '" data-topic="' + esc(c.id) + '" aria-pressed="' + (S.topic === c.id) + '" style="--tc:' + c.color + '" title="' + esc(c.name) + '">' +
      '<span class="tdot" aria-hidden="true"></span>' + esc(c.name) + '<small>' + c.count.toLocaleString('en-US') + '</small></button>'
    )).join('');
    wrap.innerHTML = html;
  }

  function renderVoiceChips() {
    const plan = D.plan || {};
    const totalPerVoice = Number(plan.clipsPerVoice || plan.clips || 0);
    const byVoice = plan.audioByVoice || {};
    VOICE_IDS.forEach((id) => {
      const btn = document.querySelector('#voice-chips [data-voice="' + id + '"]');
      if (!btn) return;
      const on = S.voice === id;
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      const nm = btn.querySelector('.v-text small');
      if (nm) nm.textContent = voiceLabel(id);
      const ready = Number(byVoice[id]) || 0;
      const st = btn.querySelector('.v-status');
      if (st) {
        st.classList.remove('ready', 'preview');
        if (ready <= 0) {
          st.textContent = 'preview';
          st.classList.add('preview');
        } else if (totalPerVoice && ready >= totalPerVoice) {
          st.textContent = 'ready';
          st.classList.add('ready');
        } else {
          st.textContent = 'partial';
          st.classList.add('ready');
        }
        st.title = ready.toLocaleString('en-US') + ' of ' + totalPerVoice.toLocaleString('en-US') + ' clips generated';
      }
    });

    const hasM = Number(byVoice.male) > 0;
    const hasF = Number(byVoice.female) > 0;
    const hint = $('#voice-hint');
    const note = $('#voice-note');
    if (hint) {
      hint.textContent = (hasM || hasF)
        ? 'switch between male and female'
        : 'male / female preview uses your browser voice';
    }
    const completeM = totalPerVoice > 0 && Number(byVoice.male) >= totalPerVoice;
    const completeF = totalPerVoice > 0 && Number(byVoice.female) >= totalPerVoice;
    if (note) {
      if (completeM && completeF) {
        note.textContent = 'Both studio voices are ready. Switching voice replays the current part in the other voice.';
      } else if (hasM && hasF) {
        note.textContent = 'Both voices have some studio clips; anything missing plays as a browser preview in that voice. Switching voice replays the current part.';
      } else if (hasM || hasF) {
        const missing = hasM ? 'Female' : 'Male';
        note.textContent = missing + ' studio clips are not generated yet — that voice plays as a browser preview. Switching voice replays the current part.';
      } else {
        note.textContent = 'No SpeechGen studio clips yet. Male and female both preview with your browser voice, and switch instantly.';
      }
    }
  }

  function syncControls() {
    $$('#seg-chips .seg-chip').forEach((b) => {
      const on = S.segs.has(b.dataset.seg);
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $$('#freq-chips .chip').forEach((b) => {
      const on = b.dataset.freq === S.freq;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $$('#order-chips .chip').forEach((b) => {
      const on = b.dataset.order === S.order;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const tr = $('#tog-repeat'), tl = $('#tog-loop');
    tr.classList.toggle('is-on', S.repeat);
    tr.setAttribute('aria-pressed', S.repeat ? 'true' : 'false');
    tl.classList.toggle('is-on', S.loop);
    tl.setAttribute('aria-pressed', S.loop ? 'true' : 'false');
    const sp = $('#btn-speed');
    sp.textContent = (S.speed === 1 ? '1' : S.speed) + '×';
  }

  function renderStartState() {
    const r = resumable();
    const label = $('#start-label');
    const beginning = $('#btn-beginning');
    if (r) {
      label.textContent = 'Resume · ' + S.queue[r.idx].verb;
      beginning.hidden = false;
    } else {
      label.textContent = 'Start listening';
      beginning.hidden = true;
    }
  }

  function settingsChanged() {
    const wasActive = S.started || S.playing;
    if (S.clockStart) stopClock();
    clearGap();
    stopSessionAudio();
    S.started = false;
    S.playing = false;
    S.finished = false;
    S.sessionWords = 0;
    persistSettings();
    rebuildQueue();
    syncControls();
    renderLibraryChips();
    renderTopicChips();
    renderVoiceChips();
    updateSummary();
    renderStartState();
    renderIdleStage();
    hidePlayer();
    if (wasActive) showToast('Session rebuilt — press Start listening for the new mix.');
  }

  /* ───────────────────────── source card / theme ───────────────────────── */

  function renderSource() {
    const p = D.plan || {};
    const ready = Number(p.audioClips) || 0;
    const total = Number(p.totalClips || p.clips) || 0;
    const perVoice = Number(p.clipsPerVoice || p.clips) || 0;
    const byVoice = p.audioByVoice || {};
    const readyM = Number(byVoice.male) || 0;
    const readyF = Number(byVoice.female) || 0;
    const maleName = voiceLabel('male');
    const femaleName = voiceLabel('female');

    $('#src-entries').textContent = Number(p.entries || D.entries.length).toLocaleString('en-US');
    $('#src-clips').textContent = total.toLocaleString('en-US');
    $('#voice-name').textContent = 'Male + Female';
    $('#voice-names-sub').textContent = 'SpeechGen voices';

    const badge = $('#audio-badge');
    const note = $('#audio-note');
    badge.classList.remove('ok', 'warn', 'partial');
    if (total > 0 && ready >= total) {
      badge.textContent = 'Studio audio ready';
      badge.classList.add('ok');
      note.textContent = 'Both studio voices are ready: ' + maleName + ' (male) and ' + femaleName + ' (female). Every word, meaning and example plays as a SpeechGen MP3.';
    } else if (ready <= 0) {
      badge.textContent = 'Preview voices';
      badge.classList.add('warn');
      note.textContent = 'No SpeechGen clips generated yet — male (' + maleName + ') and female (' + femaleName + ') both preview with your browser voice for now. Run generate_listen_pdf_audio.py to create the studio clips; this page picks them up automatically.';
    } else {
      badge.textContent = ready.toLocaleString('en-US') + ' of ' + total.toLocaleString('en-US') + ' clips ready';
      badge.classList.add('partial');
      note.textContent = 'Male: ' + readyM.toLocaleString('en-US') + ' / ' + perVoice.toLocaleString('en-US') + ' (' + maleName + ') · Female: ' +
        readyF.toLocaleString('en-US') + ' / ' + perVoice.toLocaleString('en-US') + ' (' + femaleName + '). Ready clips play as SpeechGen audio; anything missing falls back to the matching browser voice.';
    }
  }

  function readTheme() {
    try {
      const v = JSON.parse(localStorage.getItem(THEME_KEY));
      if (v === 'dark' || v === 'light') return v;
    } catch (_) { }
    return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  }

  function applyTheme(t) {
    document.documentElement.classList.toggle('dark', t === 'dark');
    document.documentElement.style.colorScheme = t;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#0D1616' : '#EEF1EF');
    const btn = $('#btn-theme');
    if (btn) btn.setAttribute('aria-label', t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  }

  function setTheme(t) {
    applyTheme(t);
    try { localStorage.setItem(THEME_KEY, JSON.stringify(t)); } catch (_) { }
  }

  /* ───────────────────────── player rendering ───────────────────────── */

  function setAccent(color) {
    const stage = $('#stage');
    const c = color || '#0C7265';
    stage.style.setProperty('--accent', c);
    stage.style.setProperty('--accent-on', textOn(c));
  }

  function renderIdleStage() {
    setAccent('#0C7265');
    $('#idle-state').hidden = false;
    $('#active-state').hidden = true;
    $('#done-state').hidden = true;
    $('#stage-label').textContent = 'Ready when you are';
    $('#stage-count').textContent = '';
    $('#mode-pill').hidden = true;
  }

  function updateModePill() {
    const pill = $('#mode-pill');
    if (S.clipMode === 'fallback') {
      pill.textContent = 'Browser preview · ' + (S.voice === 'female' ? 'female voice' : 'male voice');
      pill.hidden = false;
    } else {
      pill.hidden = true;
    }
  }

  function updateTransportUI() {
    const playing = S.playing && S.started && !S.finished;
    document.body.classList.toggle('is-playing', playing);
    const btn = $('#btn-play');
    btn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    btn.setAttribute('title', playing ? 'Pause (Space)' : 'Play (Space)');
    const ip = btn.querySelector('.ic-play');
    const ipa = btn.querySelector('.ic-pause');
    if (ip) ip.hidden = playing;
    if (ipa) ipa.hidden = !playing;
    if ('mediaSession' in navigator) {
      try { navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'; } catch (_) { }
    }
  }

  function showPlayer() { $('#player-bar').hidden = false; }
  function hidePlayer() { $('#player-bar').hidden = true; }

  function renderSegTrack(entry, steps, kind) {
    const base = baseKinds(entry);
    const curBase = base.indexOf(kind);
    const pass2 = S.repeat && S.stepIndex >= base.length;
    const wrap = $('#seg-track');
    wrap.innerHTML = base.map((k, i) => {
      const active = k === kind;
      const done = !active && (pass2 || i < curBase);
      const off = !S.segs.has(k);
      const cls = 'seg-pill' + (active ? ' is-active' : '') + (done ? ' is-done' : '') + (off ? ' is-off' : '');
      return '<button type="button" class="' + cls + '" data-kind="' + k + '" role="tab" aria-selected="' + active +
        '"' + (off ? ' disabled' : '') + '>' +
        '<span class="sp-label">Step ' + (i + 1) + '</span>' +
        '<span class="sp-text">' + esc(KIND_LABEL[k]) + '</span>' +
        '<span class="sp-prog" data-prog="' + k + '"></span></button>';
    }).join('');
    syncOffSegments(entry);
  }

  function syncOffSegments(entry) {
    // Segments excluded from the mix still show in the transcript, dimmed.
    $$('#transcript .tblock').forEach((b) => {
      const k = b.dataset.kind;
      const off = !S.segs.has(k);
      b.classList.toggle('is-off', off);
      b.classList.toggle('can-click', !off);
      b.setAttribute('aria-disabled', off ? 'true' : 'false');
      b.setAttribute('tabindex', off ? '-1' : '0');
    });
  }

  /* ——— the session playlist: every word of the queue, 10 rows visible,
     scrollable, with the current word highlighted, progress and Back / Next ——— */

  function entryCategory(entry) {
    return (D.categories || [])[entry.ci] || categoryById(entry.cat) || null;
  }

  function playlistTag(entry, cat) {
    if (entry.group === 'vocab') return (cat && cat.short) || entry.level || 'word';
    return (cat && (cat.short || cat.name)) || entry.sub || 'phrasal verb';
  }

  function buildPlaylist() {
    const list = $('#pl-list');
    const q = S.queue;
    S.plRows = [];
    if (!list) return;
    if (!q.length) {
      list.innerHTML = '';
      return;
    }
    const pl = $('#playlist');
    if (pl) pl.style.setProperty('--pl-visible', String(PLAYLIST_ROWS));
    list.innerHTML = q.map((e, i) => {
      const cat = entryCategory(e);
      const color = (cat && cat.color) || '#0C7265';
      const tag = playlistTag(e, cat);
      const num = i + 1;
      return '<button type="button" class="pl-row" data-jump="' + i + '" role="option" aria-selected="false" tabindex="-1"' +
        ' title="' + esc(num + '. ' + e.verb + ' — ' + (e.meaning || '')) + '">' +
        '<span class="pl-idx" aria-hidden="true">' + (num < 10 ? '0' + num : num) + '</span>' +
        '<b class="pl-word">' + esc(e.verb) + '</b>' +
        '<span class="pl-gloss">' + esc(e.meaning || '') + '</span>' +
        '<span class="pl-tag" style="--tc:' + esc(color) + '">' + esc(tag) + '</span>' +
        '</button>';
    }).join('');
    S.plRows = Array.from(list.children);
    list.scrollTop = 0;
    const shown = $('#pl-shown');
    if (shown) {
      const total = q.length.toLocaleString('en-US');
      shown.textContent = q.length > PLAYLIST_ROWS
        ? 'Showing ' + PLAYLIST_ROWS + ' of ' + total + ' words — scroll for the rest'
        : total + (q.length === 1 ? ' word' : ' words') + ' in this session';
    }
  }

  function scrollPlaylistToCurrent() {
    const list = $('#pl-list');
    const row = S.plRows && S.plRows[S.qIndex];
    if (!list || !row || list.hidden) return;
    const top = row.offsetTop;
    const h = row.offsetHeight || 1;
    const viewTop = list.scrollTop;
    const viewH = list.clientHeight || 1;
    if (top < viewTop || top + h > viewTop + viewH) {
      const target = Math.max(0, Math.round(top - (viewH - h) / 2));
      const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      // a far jump (or the first position of a resumed session) lands at once;
      // stepping to the next words glides
      if (calm || Math.abs(target - viewTop) > Math.max(600, viewH * 2) || typeof list.scrollTo !== 'function') {
        list.scrollTop = target;
      } else {
        list.scrollTo({ top: target, behavior: 'smooth' });
      }
    }
  }

  function syncPlaylist() {
    const rows = S.plRows || [];
    const q = S.queue;
    const total = q.length;
    if (!rows.length || rows.length !== total) return;
    const i = Math.max(0, Math.min(S.qIndex, total - 1));
    const entry = q[i];
    const stepsN = entry ? Math.max(1, stepsFor(entry).length) : 1;
    const pct = total ? ((i + (S.stepIndex / stepsN)) / total) * 100 : 0;
    const shownNum = i + 1;
    const label = 'Word ' + shownNum.toLocaleString('en-US') + ' of ' + total.toLocaleString('en-US');
    const prog = $('#pl-progress');
    if (prog) prog.textContent = label;
    const cnt = $('#pl-count');
    if (cnt) cnt.textContent = shownNum.toLocaleString('en-US') + ' / ' + total.toLocaleString('en-US');
    const fill = $('#pl-fill');
    if (fill) fill.style.width = Math.max(0, Math.min(100, pct)).toFixed(2) + '%';
    const prev = $('#pl-prev'), next = $('#pl-next');
    if (prev) prev.disabled = S.finished || i <= 0;
    if (next) next.disabled = S.finished || (i >= total - 1 && !S.loop);
    for (let j = 0; j < rows.length; j++) {
      const row = rows[j];
      const isCur = j === i;
      const isDone = j < i;
      row.classList.toggle('is-current', isCur);
      row.classList.toggle('is-done', isDone);
      row.setAttribute('aria-selected', isCur ? 'true' : 'false');
      if (isCur) row.setAttribute('aria-current', 'true');
      else row.removeAttribute('aria-current');
      row.tabIndex = isCur ? 0 : -1;
      const idx = row.firstElementChild;
      if (idx) idx.textContent = isCur ? '▶' : (isDone ? '✓' : (j + 1 < 10 ? '0' + (j + 1) : String(j + 1)));
    }
    scrollPlaylistToCurrent();
  }

  function playlistPrev() {
    if (!S.started || S.finished) return;
    if (S.qIndex > 0) {
      S.playing = true;
      jumpTo(S.qIndex - 1, 0);
    }
  }

  function updateMediaSession(entry, kind) {
    if (!('mediaSession' in navigator)) return;
    try {
      const cat = D.categories[entry.ci];
      navigator.mediaSession.metadata = new MediaMetadata({
        title: entry.verb + ' — ' + KIND_LABEL[kind],
        artist: '400 Phrasal Verbs · ' + (cat ? cat.name : ''),
        album: 'ListenPDF'
      });
    } catch (_) { }
  }

  function updateStepUI(entry, kind) {
    const cat = D.categories[entry.ci] || { name: '', color: '#0C7265' };
    const steps = stepsFor(entry);
    const stepNo = S.stepIndex + 1;
    setAccent(cat.color);
    $('#idle-state').hidden = true;
    $('#done-state').hidden = true;
    $('#active-state').hidden = false;

    $('#stage-label').textContent = S.playing ? 'Now playing' : 'Paused';
    $('#stage-count').textContent = 'Word ' + (S.qIndex + 1) + ' of ' + S.queue.length + ' · Step ' + stepNo + ' of ' + steps.length;
    $('#stage-sub').textContent = cat.name + ' · ' + entry.sub + (entry.ipa ? ' · ' + entry.ipa : '');
    $('#stage-verb').textContent = entry.verb;
    $('#stage-meaning').textContent = entry.meaning;
    $('#stage-ex1').textContent = entry.examples[0] || '';
    $('#stage-ex2').textContent = entry.examples[1] || '';
    renderSegTrack(entry, steps, kind);
    syncOffSegments(entry);
    $$('#transcript .tblock').forEach((b) => b.classList.toggle('is-active', b.dataset.kind === kind));
    syncPlaylist();
    updateModePill();

    const curText = textOf(entry, kind);
    $('#bar-kind').textContent = KIND_LABEL[kind].toUpperCase();
    $('#bar-text').textContent = curText;
    $('#bar-sub').textContent = entry.verb + ' · ' + entry.sub;
    const progress = S.queue.length ? ((S.qIndex + (S.stepIndex / Math.max(1, steps.length))) / S.queue.length) * 100 : 0;
    $('#bar-fill').style.width = Math.max(0, Math.min(100, progress)).toFixed(2) + '%';
    $('#clip-fill').style.width = '0%';
    $('#bar-time').textContent = '0:00 / ' + fmtClock(clipSeconds(entry, kind));
    S.currentDuration = clipSeconds(entry, kind);
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.setPositionState({
          duration: Math.max(0, S.currentDuration), playbackRate: S.speed, position: 0
        });
      } catch (_) { }
    }

    // remember where we are so closing the tab does not lose the place
    saved.cursor = { eid: entry.id, step: S.stepIndex, key: queueKey() };
    saveStore();
    renderStartState();
    updateMediaSession(entry, kind);
    updateTransportUI();
  }

  function resetSegmentProgress() {
    $$('#seg-track .sp-prog').forEach((p) => { p.style.width = '0%'; });
    $('#clip-fill').style.width = '0%';
  }

  function updatePlaybackProgress() {
    if (S.clipMode !== 'audio' || !S.started) return;
    const entry = currentEntry();
    const kind = currentKind();
    if (!entry || !kind) return;
    const dur = (isFinite(audio.duration) && audio.duration > 0) ? audio.duration : clipSeconds(entry, kind);
    const cur = isFinite(audio.currentTime) ? audio.currentTime : 0;
    const pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;
    $('#clip-fill').style.width = pct.toFixed(1) + '%';
    const seg = document.querySelector('#seg-track .sp-prog[data-prog="' + kind + '"]');
    if (seg) seg.style.width = pct.toFixed(1) + '%';
    $('#bar-time').textContent = fmtClock(cur) + ' / ' + fmtClock(dur);
  }

  /* ───────────────────────── audio & speech playback ───────────────────────── */

  function pickVoice() {
    if (!('speechSynthesis' in window)) return null;
    let voices = [];
    try { voices = speechSynthesis.getVoices() || []; } catch (_) { }
    if (!voices.length) return null;
    const en = voices.filter((v) => /^en([-_]|$)/i.test(v.lang || ''));
    const pool = en.length ? en : voices;
    const female = /aria|jenny|zira|samantha|victoria|karen|moira|tessa|susan|hazel|eva|linda|female|woman|girl|sonia|michelle|emma|ava|joanna|salli|kendra|kimberly|ivy|sara|nancy|chloe|olivia|allison|serena|kate|libby|maisie|amelie/i;
    const male = /david|mark|guy|ryan|george|daniel|alex|fred|tom|male|man|boy|matthew|brian|christopher|eric|roger|steffan|william|james|john|paul|richard|thomas|tony|liam|connor|arthur|oliver|charlie|edward|andrew/i;
    const want = S.voice === 'female' ? female : male;
    const other = S.voice === 'female' ? male : female;
    const preferred = pool.find((v) => want.test(v.name || ''));
    if (preferred) return preferred;
    const neutral = pool.find((v) => !other.test(v.name || ''));
    return neutral || pool[0] || null;
  }

  function resumeFallbackSpeech(entry, kind, token) {
    const text = textOf(entry, kind);
    if (!('speechSynthesis' in window) || !text) {
      S.playing = false;
      stopClock();
      updateTransportUI();
      showToast('Audio is not available in this browser. Try Chrome or Edge.');
      return;
    }
    try { speechSynthesis.cancel(); } catch (_) { }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    u.rate = S.speed;
    const v = pickVoice();
    if (v) u.voice = v;
    u.onend = () => {
      if (token !== S.loadToken) return;
      handleClipEnded();
    };
    u.onerror = (ev) => {
      if (token !== S.loadToken) return;
      if (ev && (ev.error === 'interrupted' || ev.error === 'canceled')) return;
      S.playing = false;
      stopClock();
      updateTransportUI();
      showToast('The browser voice stopped unexpectedly. Press play to try again.');
    };
    try { speechSynthesis.speak(u); } catch (_) { /* ignore */ }
  }

  function playCurrent() {
    const entry = currentEntry();
    if (!entry) { finishSession(); return; }
    const steps = stepsFor(entry);
    if (!steps.length) { nextOrFinish(); return; }
    if (S.stepIndex >= steps.length) S.stepIndex = 0;
    const kind = steps[S.stepIndex];
    const token = ++S.loadToken;
    clearGap();
    S.pendingGap = false;

    // clean up any browser speech still talking
    try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (_) { }

    updateStepUI(entry, kind);
    const hasFile = hasAudio(entry, S.voice, kind);
    if (hasFile) {
      S.clipMode = 'audio';
      audio.pause();
      audio.onended = null;
      audio.onerror = null;
      audio.ontimeupdate = null;
      audio.onloadedmetadata = null;
      audio.src = audioPath(entry, kind, S.voice);
      audio.playbackRate = S.speed;
      try { audio.currentTime = 0; } catch (_) { }
      S.currentDuration = clipSeconds(entry, kind);
      audio.onloadedmetadata = () => {
        if (token !== S.loadToken) return;
        if (isFinite(audio.duration) && audio.duration > 0) {
          S.currentDuration = audio.duration;
          $('#bar-time').textContent = fmtClock(audio.currentTime) + ' / ' + fmtClock(audio.duration);
        }
      };
      audio.ontimeupdate = () => { if (token === S.loadToken) updatePlaybackProgress(); };
      audio.onended = () => { if (token === S.loadToken) handleClipEnded(); };
      audio.onerror = () => {
        if (token !== S.loadToken) return;
        fallbackForClip(entry, kind, token, 'That clip is missing — using the browser voice for now.');
      };
      updateModePill();
      updateTransportUI();
      if (S.playing) startClock();
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err) => {
          if (token !== S.loadToken) return;
          if (err && err.name === 'AbortError') return;
          if (err && err.name === 'NotAllowedError') {
            S.playing = false;
            stopClock();
            updateTransportUI();
            showToast('Press the play button once to allow audio.');
          } else {
            fallbackForClip(entry, kind, token, 'That clip could not start — using the browser voice for now.');
          }
        });
      }
    } else {
      fallbackForClip(entry, kind, token, null);
    }
  }

  function fallbackForClip(entry, kind, token, note) {
    if (token !== S.loadToken) return;
    if (S.fallbackToken === token) return; // the error and the play() promise can both report the same failure
    S.fallbackToken = token;
    S.clipMode = 'fallback';
    updateModePill();
    resetSegmentProgress();
    $('#bar-time').textContent = '0:00 / ~' + fmtClock(clipSeconds(entry, kind));
    if (note) showToast(note);
    resumeFallbackSpeech(entry, kind, token);
  }

  function handleClipEnded() {
    if (!S.started || S.finished) return;
    if (!S.playing) return;
    resetSegmentProgress();
    nextOrFinish();
  }

  function nextOrFinish() {
    const entry = currentEntry();
    if (!entry) { finishSession(); return; }
    const steps = stepsFor(entry);
    if (S.stepIndex + 1 < steps.length) {
      S.stepIndex += 1;
      gapThenPlay();
      return;
    }
    markWordDone();
    if (S.qIndex + 1 < S.queue.length) {
      S.qIndex += 1;
      S.stepIndex = 0;
      gapThenPlay();
      return;
    }
    if (S.loop) {
      S.qIndex = 0;
      S.stepIndex = 0;
      gapThenPlay();
      return;
    }
    finishSession();
  }

  function playNextOrRemember() {
    S.gapTimer = null;
    if (S.started && S.playing) playCurrent();
    else S.pendingGap = true;
  }

  function gapThenPlay() {
    clearGap();
    S.pendingGap = false;
    // Screen off / another app: background timers are throttled (or frozen), so
    // start the next clip right inside the ended event and keep the stream alive.
    if (document.hidden) { playNextOrRemember(); return; }
    S.gapTimer = setTimeout(playNextOrRemember, 230);
  }

  function clearGap() {
    if (S.gapTimer) { clearTimeout(S.gapTimer); S.gapTimer = null; }
  }

  function stopSessionAudio() {
    S.loadToken += 1;
    clearGap();
    try { audio.pause(); } catch (_) { }
    audio.onended = null;
    audio.onerror = null;
    audio.ontimeupdate = null;
    audio.onloadedmetadata = null;
    try { audio.removeAttribute('src'); audio.load(); } catch (_) { }
    try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (_) { }
  }

  function beginSession(qIndex, stepIndex) {
    stopSessionAudio();
    S.started = true;
    S.finished = false;
    S.playing = true;
    S.qIndex = Math.max(0, Math.min(qIndex, S.queue.length - 1));
    S.stepIndex = 0;
    S.sessionWords = 0;
    S.sessionStartSecs = saved.secs;
    const entry = currentEntry();
    if (!entry) { S.started = false; S.playing = false; return; }
    S.stepIndex = Math.max(0, Math.min(stepIndex || 0, stepsFor(entry).length - 1));
    buildPlaylist();
    showPlayer();
    startClock();
    playCurrent();
  }

  function startSession(opts) {
    opts = opts || {};
    if (!S.queue.length) {
      showToast('No words match this mix - try All books or another filter.');
      return;
    }
    const r = opts.fromBeginning ? null : resumable();
    if (r) {
      beginSession(r.idx, r.step);
    } else {
      if (opts.fromBeginning) { saved.cursor = null; saveStore(); }
      beginSession(0, 0);
    }
  }

  function jumpTo(qIndex, stepIndex) {
    if (!S.started || S.finished) return;
    if (qIndex < 0 || qIndex >= S.queue.length) return;
    stopCurrentClipOnly();
    S.qIndex = qIndex;
    S.stepIndex = stepIndex || 0;
    S.playing = true;
    playCurrent();
  }

  function stopCurrentClipOnly() {
    S.loadToken += 1;
    clearGap();
    S.pendingGap = false;
    try { audio.pause(); } catch (_) { }
    audio.onended = null;
    audio.onerror = null;
    audio.ontimeupdate = null;
    audio.onloadedmetadata = null;
    try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (_) { }
  }

  function pauseSession(msg) {
    if (!S.started || S.finished) return;
    if (S.gapTimer) {
      clearGap();
      S.pendingGap = true;
    }
    if (S.clipMode === 'audio') {
      try { audio.pause(); } catch (_) { }
    } else {
      try { if ('speechSynthesis' in window) speechSynthesis.pause(); } catch (_) { }
    }
    S.playing = false;
    stopClock();
    updateTransportUI();
    const entry = currentEntry();
    if (entry) $('#stage-label').textContent = 'Paused';
    if (msg) showToast(msg);
  }

  function resumeSession() {
    if (!S.started || S.finished) return;
    S.playing = true;
    startClock();
    updateTransportUI();
    const entry = currentEntry();
    if (entry) $('#stage-label').textContent = 'Now playing';
    if (S.pendingGap) {
      S.pendingGap = false;
      playCurrent();
      return;
    }
    if (S.clipMode === 'audio') {
      const token = S.loadToken;
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err) => {
          if (token !== S.loadToken) return;
          if (err && err.name === 'NotAllowedError') {
            S.playing = false;
            stopClock();
            updateTransportUI();
            showToast('Tap play once to continue.');
          } else if (err && err.name !== 'AbortError') {
            fallbackForClip(entry, currentKind(), token, 'That clip could not restart — using the browser voice.');
          }
        });
      }
    } else {
      try { if ('speechSynthesis' in window) speechSynthesis.resume(); } catch (_) { }
    }
  }

  function togglePlay() {
    if (!S.started || S.finished) {
      if (S.finished) startSession({ fromBeginning: true });
      else startSession({});
      return;
    }
    if (S.playing) pauseSession();
    else resumeSession();
  }

  function applySpeed() {
    if (S.clipMode === 'audio') {
      audio.playbackRate = S.speed;
    }
    // browser speech cannot change rate mid-sentence; restart the current clip
    if (S.clipMode === 'fallback' && S.started && S.playing) {
      playCurrent();
    }
  }

  function cycleSpeed() {
    const i = SPEEDS.indexOf(S.speed);
    S.speed = SPEEDS[(i + 1) % SPEEDS.length];
    persistSettings();
    syncControls();
    applySpeed();
    showToast('Speed ' + (S.speed === 1 ? '1' : S.speed) + '×');
  }

  function nextWord() {
    if (!S.started || S.finished) return;
    if (S.qIndex + 1 < S.queue.length) {
      jumpTo(S.qIndex + 1, 0);
    } else if (S.loop) {
      jumpTo(0, 0);
    } else {
      finishSession();
    }
  }

  function prevWord() {
    if (!S.started || S.finished) return;
    const atStart = S.stepIndex === 0 && !(S.clipMode === 'audio' && isFinite(audio.currentTime) && audio.currentTime > 1.5);
    if (atStart && S.qIndex > 0) jumpTo(S.qIndex - 1, 0);
    else jumpTo(S.qIndex, 0);
  }

  function replayWord() {
    if (S.finished) { startSession({ fromBeginning: true }); return; }
    if (!S.started) { startSession({}); return; }
    S.playing = true;
    jumpTo(S.qIndex, 0);
  }

  function finishSession() {
    const elapsed = Math.max(0, saved.secs - (S.sessionStartSecs || 0));
    S.loadToken += 1;
    clearGap();
    S.pendingGap = false;
    try { audio.pause(); } catch (_) { }
    audio.onended = null;
    audio.onerror = null;
    audio.ontimeupdate = null;
    audio.onloadedmetadata = null;
    try { audio.removeAttribute('src'); audio.load(); } catch (_) { }
    try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (_) { }
    if (S.playing) stopClock();
    S.playing = false;
    S.started = false;
    S.finished = true;
    saved.cursor = null;
    saved.sessions = (Number(saved.sessions) || 0) + 1;
    saveStore();
    hidePlayer();
    document.body.classList.remove('is-playing');
    setAccent('#0C7265');
    $('#idle-state').hidden = true;
    $('#active-state').hidden = true;
    $('#done-state').hidden = false;
    $('#stage-label').textContent = 'Session complete';
    $('#stage-count').textContent = '';
    $('#mode-pill').hidden = true;
    const words = S.sessionWords;
    const timeTxt = elapsed >= 45 ? 'in about ' + fmtDurationLong(elapsed) : 'in under a minute';
    $('#done-text').textContent = words
      ? 'You listened to ' + words + ' word' + (words === 1 ? '' : 's') + ' ' + timeTxt + '. The page remembers your place — start a new mix whenever you are ready.'
      : 'Nice listening. Start another mix whenever you are ready.';
    $('#bar-fill').style.width = '100%';
    $('#clip-fill').style.width = '0%';
    renderStartState();
    updateTransportUI();
    if ('mediaSession' in navigator) {
      try { navigator.mediaSession.playbackState = 'none'; } catch (_) { }
    }
  }

  /* ───────────────────────── event wiring ───────────────────────── */

  function bindEvents() {
    // theme
    $('#btn-theme').addEventListener('click', () => {
      setTheme(document.documentElement.classList.contains('dark') ? 'light' : 'dark');
    });

    // segment toggles
    $('#seg-chips').addEventListener('click', (ev) => {
      const b = ev.target.closest('.seg-chip');
      if (!b) return;
      const k = b.dataset.seg;
      const next = new Set(S.segs);
      if (next.has(k)) {
        if (next.size === 1) { showToast('Keep at least one part in the stream.'); return; }
        next.delete(k);
      } else {
        next.add(k);
      }
      S.segs = next;
      settingsChanged();
    });

    // library select
    $('#library-chips').addEventListener('click', (ev) => {
      const b = ev.target.closest('.chip.library');
      if (!b) return;
      const next = b.dataset.library;
      if (!['all', 'pv', 'vocab'].includes(next) || next === S.library) return;
      S.library = next;
      S.topic = 'all';
      settingsChanged();
    });

    // topic / level single select
    $('#topic-chips').addEventListener('click', (ev) => {
      const b = ev.target.closest('.chip.topic');
      if (!b) return;
      const next = b.dataset.topic || 'all';
      if (next === S.topic) return;
      S.topic = next;
      settingsChanged();
    });

    // voice select (male / female studio voice, or browser preview voice)
    $('#voice-chips').addEventListener('click', (ev) => {
      const b = ev.target.closest('.voice-chip');
      if (!b) return;
      const next = b.dataset.voice;
      if (!VOICE_IDS.includes(next) || next === S.voice) return;
      S.voice = next;
      persistSettings();
      syncControls();
      renderVoiceChips();
      const active = S.started && !S.finished;
      if (active) {
        // replay the current part immediately in the new voice
        clearGap();
        S.pendingGap = false;
        S.playing = true;
        playCurrent();
      }
      const studioReady = Number(((D.plan || {}).audioByVoice || {})[next]) || 0;
      showToast((next === 'female' ? 'Female ' : 'Male ') + (studioReady > 0 ? 'voice · ' : 'preview · ') +
        voiceLabel(next) + (studioReady > 0 ? '' : ' (browser voice)'));
    });

    // frequency single select
    $('#freq-chips').addEventListener('click', (ev) => {
      const b = ev.target.closest('.chip');
      if (!b) return;
      const next = b.dataset.freq;
      if (next === S.freq) return;
      S.freq = next;
      settingsChanged();
    });

    // order single select
    $('#order-chips').addEventListener('click', (ev) => {
      const b = ev.target.closest('.chip');
      if (!b) return;
      const next = b.dataset.order;
      if (next === S.order) return;
      S.order = next;
      settingsChanged();
    });

    // toggles
    $('#tog-repeat').addEventListener('click', () => { S.repeat = !S.repeat; settingsChanged(); });
    $('#tog-loop').addEventListener('click', () => { S.loop = !S.loop; settingsChanged(); });

    // start / restart
    $('#btn-start').addEventListener('click', () => startSession({}));
    $('#btn-beginning').addEventListener('click', () => startSession({ fromBeginning: true }));
    $('#btn-again').addEventListener('click', () => startSession({ fromBeginning: true }));

    // transport
    $('#btn-play').addEventListener('click', togglePlay);
    $('#btn-prev').addEventListener('click', prevWord);
    $('#btn-next').addEventListener('click', nextWord);
    $('#btn-replay').addEventListener('click', replayWord);
    $('#btn-speed').addEventListener('click', cycleSpeed);

    // stage: segment pills + transcript blocks + session playlist
    $('#seg-track').addEventListener('click', (ev) => {
      const b = ev.target.closest('.seg-pill');
      if (!b || b.disabled || !S.started || S.finished) return;
      const entry = currentEntry();
      const base = baseKinds(entry);
      const idx = base.indexOf(b.dataset.kind);
      if (idx < 0) return;
      const offset = S.repeat && S.stepIndex >= base.length ? base.length : 0;
      S.playing = true;
      jumpTo(S.qIndex, idx + offset);
    });

    $('#transcript').addEventListener('click', (ev) => {
      const tb = ev.target.closest('.tblock');
      if (!tb || tb.classList.contains('is-off') || !S.started || S.finished) return;
      const entry = currentEntry();
      const base = baseKinds(entry);
      const idx = base.indexOf(tb.dataset.kind);
      if (idx < 0) return;
      const offset = S.repeat && S.stepIndex >= base.length ? base.length : 0;
      S.playing = true;
      jumpTo(S.qIndex, idx + offset);
    });

    $('#transcript').addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const tb = ev.target.closest('.tblock');
      if (!tb) return;
      ev.preventDefault();
      tb.click();
    });

    // session playlist: tap a word to jump, or step with Back / Next
    $('#pl-prev').addEventListener('click', playlistPrev);
    $('#pl-next').addEventListener('click', nextWord);
    $('#pl-list').addEventListener('click', (ev) => {
      const b = ev.target.closest('.pl-row');
      if (!b || !S.started || S.finished) return;
      const idx = Number(b.dataset.jump);
      if (!Number.isFinite(idx) || idx < 0 || idx >= S.queue.length) return;
      S.playing = true;
      jumpTo(idx, 0);
    });
    $('#pl-list').addEventListener('keydown', (ev) => {
      if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
      ev.preventDefault();
      if (ev.key === 'ArrowDown') nextWord();
      else playlistPrev();
    });

    // keyboard shortcuts
    document.addEventListener('keydown', (ev) => {
      const t = ev.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (ev.code === 'Space') {
        if (t && t.closest && t.closest('button, a')) return; // let focused controls work naturally
        ev.preventDefault();
        togglePlay();
      } else if (ev.key === 'ArrowRight') {
        ev.preventDefault();
        nextWord();
      } else if (ev.key === 'ArrowLeft') {
        ev.preventDefault();
        prevWord();
      } else if (ev.key === 'r' || ev.key === 'R') {
        ev.preventDefault();
        replayWord();
      }
    });

    // save stats if the page is closing; when the screen locks or the app goes
    // away mid-gap, skip the pause timer and start the next clip immediately
    window.addEventListener('pagehide', () => { if (S.clockStart) flushClock(); saveStore(); });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) return;
      if (S.clockStart) flushClock();
      if (S.gapTimer) {
        clearGap();
        if (S.started && S.playing) playCurrent();
        else S.pendingGap = true;
      }
    });
    window.addEventListener('beforeunload', () => { if (S.clockStart) flushClock(); saveStore(); });
  }

  function setupMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.setActionHandler('play', () => { if (S.finished) startSession({ fromBeginning: true }); else if (S.started) resumeSession(); });
      ms.setActionHandler('pause', () => pauseSession());
      ms.setActionHandler('previoustrack', () => prevWord());
      ms.setActionHandler('nexttrack', () => nextWord());
      ms.setActionHandler('stop', () => { if (S.started && !S.finished) { pauseSession(); } });
    } catch (_) { }
  }

  audio.addEventListener('ratechange', () => {
    // keep speed UI truthful if the browser clamps/changes the rate
    if (S.clipMode === 'audio') {
      const shown = (S.speed === 1 ? '1' : S.speed) + '×';
      $('#btn-speed').textContent = shown;
    }
  });

  function init() {
    applyTheme(readTheme());
    restoreSettings();
    if ('speechSynthesis' in window) {
      try { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => { }; } catch (_) { }
    }
    bindEvents();
    setupMediaSession();
    renderLibraryChips();
    renderTopicChips();
    renderVoiceChips();
    syncControls();
    rebuildQueue();
    updateSummary();
    renderStartState();
    renderIdleStage();
    updateStatsUI();
    renderSource();
    $('#btn-speed').textContent = (S.speed === 1 ? '1' : S.speed) + '×';
  }

  init();

  // Small read-only hook for automated checks (no effect on the app).
  window.__listenPdf = {
    state: S,
    get saved() { return saved; },
    startSession: startSession,
    togglePlay: togglePlay,
    nextWord: nextWord,
    prevWord: prevWord,
    playlistPrev: playlistPrev,
    replayWord: replayWord,
    finishSession: finishSession,
    cycleSpeed: cycleSpeed,
    audioSrc: () => audio.currentSrc || audio.src || ''
  };
})();
