# English Hub ✎🎯⚡🧮🎧

Dictation, vocabulary quiz, tense-drill, noun-sorting, listen-in-context, and hands-free audio apps, built from my own
English books (Master Vocab · 12-English-Tenses Situation Guide · 400 Phrasal Verbs).

- **ListenPDF 🎧** — hands-free listening from **400 Phrasal Verbs + Master
  Vocab A1–C1** (400 phrasal verbs in 12 topics and 4,932 words across A1, A2,
  B1, B2, C1). Every entry is a mini audio lesson — the **word**, its
  **meaning**, **Example 1** and **Example 2** (21,328 short clips per voice).
  Choose a **library** (All books / Phrasal Verbs / A1–C1 Words), then a topic
  or level, which parts to include, Very common / Common for phrasal verbs,
  book order or shuffle, "say each part twice", loop, and speed (0.75×–1.5×).
  Pick a **male or female voice** (SpeechGen voices: Matthew plus / Ava US) —
  switching voice replays the current part in the other voice. Press Start and
  it plays as one continuous stream while you work: a floating player follows
  you, playback keeps running in another tab/app, and Media Session controls
  work on the lock screen/headset. The stage also shows the whole session as a
  **scrollable playlist** — 10 words visible at a time (like the ContextBot
  picker: word, meaning, topic/level tag), the current word highlighted and
  heard words ticked, with **Back / Next** buttons, a **Word 12 of 50** progress
  bar, and tap-to-jump on any row (or ↑/↓ on the focused list). Closing the tab
  saves your place; next visit
  the button says "Resume · wake up". It remembers stats (words heard, minutes,
  active days) and the Hub progress panel includes them. Audio is generated
  ahead of time with **SpeechGen.io** by `generate_listen_pdf_audio.py`:
  `--library all|pv|vocab`, `--levels A1,A2,B1,B2,C1`, `--voices male|female|both`,
  `--male-voice` / `--female-voice`; MP3s live in
  `listen-pdf/audio/male/` and `listen-pdf/audio/female/`, cached by text hash
  and settings so reruns only fetch missing clips. `build_listen_pdf_data.py`
  writes `listen-pdf/data.js` from the books + generated clip durations. Until
  clips are generated the page still works with matching male/female browser
  voices as previews; any missing clip falls back automatically. No API token
  ever ships to the browser.
  **Free alternative — Edge TTS:** `generate_listen_pdf_audio_edge.py` uses the
  free Microsoft Edge read-aloud neural voices (`pip install edge-tts mutagen`;
  no account or API key) — defaults `en-US-AndrewNeural` (male) and
  `en-US-AvaNeural` (female). It writes the same folders, manifest and cache
  flow, with `--voices male|female|both`, `--library all|pv|vocab`,
  `--levels`, `--kinds`, `--limit`, `--workers`, `--dry-run`.
  **Screen-off playback:** the stream advances word by word by itself
  (turn on **Loop** to keep going all night). When the page is hidden
  (phone locked / another app), the next clip starts straight from the
  clip's `ended` event instead of a background-throttled timer, and position
  state goes to the Media Session. This needs real MP3 clips on disk — the
  browser preview voice (`speechSynthesis`) always stops when the screen locks.
- **QuizWiz 🎯** — vocabulary quiz games from Master Vocab (A1–C1 + EXTRA):
  pick your level, filter words by first letters A–Z (multi-select or ALL),
  choose a game and play. Seven games — **word → meaning**, **meaning → word**,
  **listen & guess** (hear the word, pick it), **missing word** (example with a
  gap), **scramble** (unscramble the letters), **true or false**, and a
  **60-second speed round**. Every answer shows a reveal card (word, IPA,
  meanings, example, synonyms, 🔊) — wrong words become *tricky* and come back
  in mixed review until you master them. Voice/speed shared with WriteRight;
  streak and stats sync into the Hub.
- **WriteRight ✎** — listen & write dictation: words, sentences, meanings (hear the
  meaning → write the word), pronunciation clinic (stress + common-mistake notes),
  or paste your own article. Type it (auto-check with letter diff) or write it in
  your book and reveal. Spaced review brings missed words back (1 → 3 → 7 → 14
  days), daily streak, voice picker, Apple Pencil support, A–Z letter filter,
  one-tap backup/restore.
- **Pattern Reflex ⚡** — situation / question → answer-pattern reflex. A
  situation appears and you choose the pattern (formula + this-situation
  example, no tense names until you answer). Four modes — **In this
  situation…** (700 everyday moments), **Answer this question** (200 Q → A
  cards), **Make the question** (100) and **Active → Passive** (200: you read
  an ACTIVE sentence and pick the passive pattern that keeps its tense — “be”
  carries the tense, the main verb is V₃). Every situation card first explains
  the moment (who is speaking · when · what you want to say), shows the line to
  build with a gap, and hides a one-line clue behind a 💡 button; the feedback
  then explains the moment (38 situation types: habit, scene-setting, fresh
  news, deadline…), the clue, and why the pattern you picked doesn't fit this
  moment. Positives AND negatives, random options every play, wrong answers
  come back until you nail them. Data is generated by
  `build_situation_reflex.py` from `reflex_types.json` + `reflex_ctx/`.
- **Count & Measure 🧮** — countable & uncountable nouns. Ten games - **Sort it**
  (countable or uncountable? 231 nouns, incl. "both" nouns such as *a coffee /
  coffee* in a sentence), **Make it plural** (apple → apples, baby → babies,
  knife → knives — and uncountables have none), **A, an or some**, **Some or
  any?**, **Much or many?**, **A few or a little?**, **A … of** (measure words: a
  piece of advice, a slice of bread), **Is or are?**, **Right or wrong?** (judge
  a whole sentence) and **Find the mistake** (tap the word that is wrong) - plus
  a **60-second speed round**. Every answer shows the why, the picture (things
  you count one by one vs an amount you measure), examples you can hear and the
  classic mistake; wrong answers can be redone, tricky cards come back. 1,020
  cards, levels A1-C2. Data is generated by `build_count_game.py`. Stats sync
  into the Hub.
- **ContextBot 🎧** — hear your words in real YouTube clips, one after another.
  Every word of Master Vocab is played on **YouGlish** (its official widget —
  the player is an iframe YouGlish drives; a plain iframe of its `/pronounce`
  pages is blocked by YouGlish itself). The first box takes **your own words
  and phrases** ("adapt", "take off", "look forward to"): Enter adds one,
  "Paste a list…" adds many. They are always played, first in the queue — and
  they are all that plays when no level is chosen, because levels are optional
  (switch every one off). A word the book has keeps its level, meaning and
  category time, and a phrase is heard as a whole. Under it, the book: pick a
  **level** (any number — or none) and **letters A–Z**; in the picker, the
  **category switches** (**Active · Passive · Recognition** — any number on, at
  least one, each counting its words) filter both "All matching words" and
  the **exact words** (tick them in a searchable list). Then set the **time
  for each word**: from the book's category —
  **Active 10 min · Passive 5 min · Recognition 3 min**, every number editable
  — or one time for every word. Press start and the bot plays:
  for each word it loads YouGlish, the clips play one after another (or replay
  ×2 / ×3, or keep playing the whole video), and when the word's time is over
  it moves to the next word by itself. You keep the YouGlish shortcuts on the
  page: **Ctrl+Space** play / pause, **Ctrl+→** next video, **Ctrl+←**
  previous, **Ctrl+Shift+←** back 5 s for more context, **Ctrl+Shift+→**
  forward 5 s, **Ctrl+Enter** replay, **Ctrl+↓** next word, **Ctrl+↑**
  restart the word. The clock stops when you pause, a video that will not
  play is skipped, and a word is given up when YouGlish has no video for it
  or three videos in a row will not play — the summary lists every word that
  was not heard in full and why. **Leaving the page is not a pause**: the
  session goes on playing in another tab or app (you listen while doing other
  things), and closing the tab is what stops it. Your own Pause holds even in
  the middle of a clip change — a clip that was still loading when you paused
  is stopped and waits for your Play — and the clock starts only when the
  player really reports that it plays.
- **How many** — one session takes **10 / 20 / 50 / All** of the book's words
  (your own always all play), so "All matching words" does not turn into a
  five-hour sitting by accident. When words are left out, the page says so:
  under the estimate on the home screen ("Only 20 of 97 matching words play
  — “How many” is set to 20. Tap All to play every one.") and in the
  session's **Up next · 20 of 97 words** header.
- **Phrasal verbs, and every form of a verb** — beside the Master Vocab
  levels there is a deck of **375 phrasal verbs** (PV), built from *400
  Phrasal Verbs by Category*; its "Very common" ones count as Active and its
  "Common" ones as Passive. A verb is found in every form it takes, in the
  search and among your own words: **woke up**, **waking up**, **woken up**
  and **wake me up** all find **wake up**; **turn it off** finds **turn off**;
  **went** finds **go**. The regular forms are made in the app, the irregular
  ones come from the V1·V2·V3 verb book (`CB.irr`). A typed form takes the
  book verb's meaning, level and category, and is remembered as heard under
  it — and it is played exactly as typed (YouGlish is asked for "woke up").
  The phrasal verb list's own slips (past-tense headwords, "Note:" in place
  of a definition) are set right in `build_context_bot.py`, never in the
  source file. Hover a row in the picker for a verb's forms.
- **The common irregular verbs** — a deck of the book *Common Irregular
  Verbs V1·V2·V3* (IRR): the 200 rows of the list, one entry per verb —
  its **V2 · V3 as the meaning** (*"went · gone"*, *"was / were · been"*)
  and its group as the topic. "bid", the one verb the book lists in two
  senses, is one entry with both sets of forms, so the deck holds 199
  verbs. The list has no usage category: its four groups stand in — the
  essential and the common verbs are Active (100), the additional ones
  Passive (50), the less common ones Recognition (49). The same forms
  fill the gaps of `CB.irr` — 61 verbs the bigger V1·V2·V3 book does not
  list, from *bear* and *light* to *spring*, *undo* and *unlearn* — so
  **sprang**, **undid** or **rewrote** typed in the search (or among your
  own words) finds its verb just as **went** finds **go**.
- **Context around the word** — YouGlish starts every clip at the word's own
  caption, so a word that opens its caption has no lead-in and one that closes
  it has no follow-up. With **Smart** (the default) the bot asks YouGlish —
  before each clip is loaded — to open every clip **4 s earlier** (YouGlish's
  own "start delayed" setting, so the clip simply begins on the line before
  the word and plays straight through; nothing is played twice or jumped).
  After the word the bot **plays on until the sentence ends** — up to 8 s by
  default (yours: 0–20 s), and never cutting inside a line: when the time is
  up, the line being spoken plays out first. The line after your word always
  plays, even when your word is the last of its caption and that caption ends
  with a full stop — YouGlish cuts its captions by time, and the speech-to-text
  behind them puts a full stop wherever it breaks a line, so that is often not
  the end of the sentence (seen live). "U.S.", "e.g." or "15." at the end of a
  line are not the end either. **Fixed** always plays the full time after the
  word, **Off** plays the captions as they come. On the player line you see
  what the current clip does.
- **Show your line first** (on by default; it covers the player) — YouGlish
  changes its caption only when a line begins, and it shows the word's own line from the
  moment a clip is loaded. So while a clip that opened earlier is still on the
  line *before* that, its caption is one line ahead of the sound: measured
  live, the first 1.3–1.8 s of a 4 s lead-in, 0.5–1.1 s after Back, and the
  whole lead-in after a replay (YouGlish reports nothing then). Nothing the
  widget accepts changes that (a small nudge and a seek while paused were
  tried). So the player stays covered — "Context before the word", with your
  line as the line that comes next, your word highlighted in your own
  “Word highlight” colour — until the caption is right again:
  YouGlish's first live caption says when (plus a moment for its caption area
  to follow), and where it reports nothing a timer does (the lead-in length,
  3.5 s for a seek). **And never longer than you want after the video has
  started**: 1.5 s by default — your choice of 1 s, 1.5 s, 2 s or "until the
  caption is right" — because YouGlish's caption is usually right again within
  1.3–1.8 s, and waiting longer hides a video that is already playing.
  Switch it off to see the player exactly as it is.
- **Player — YouGlish's settings** — YouGlish's own settings page cannot
  reach a player embedded in another site, so its switches are here, done
  the way the embedded player allows: **Auto play** (OFF: every clip loads
  paused and waits for Play, and the clock counts only what you play), **Auto.
  move to the next result** (OFF: the video plays on instead of switching),
  **Show video information** (the clip's title and uploader, read from
  YouTube, with a link to the video), **Restricted Mode** (Kid Mode; on by
  default here), **Random Result** (YouGlish shuffles on its server, which an
  embed cannot ask for — so each word starts at a random clip among its first
  ten). Romanization is for Chinese only and does nothing for English. Also
  caption text colour, word-highlight colour, caption size, video quality
  (a lower one loads faster), and the backward duration that the Back/Forward
  buttons and Ctrl+Shift+←/→ use. **Skip a video that takes more than N s to
  load** (default 5 s, 0 = never): each further slow video in a row gets a
  little more time (5 → 10 → 15 → 20 s) so a slow connection is not skipped
  through forever. Before anything has played in a session the first clip gets
  5 s at the least and is not skipped — the browser may be refusing to
  autoplay (phones, iPad): the clock stops and a **Tap here to play** button
  under the video asks for a real tap, and with Auto play on the bot also
  nudges the player a few times by itself.
  Words heard in full are remembered per word ("heard 3×") and per day;
  minutes, words and active days sync into the Hub. Data is generated by
  `build_context_bot.py`; the bot is checked by `node _test_context_bot.js`.

No server, no build step — plain HTML/CSS/JS. Progress and themes are saved in
your browser. Installable (PWA) and works offline — except ContextBot's clips,
which play from youglish.com and YouTube and need a connection.

Deployed on GitHub Pages from `main`.
