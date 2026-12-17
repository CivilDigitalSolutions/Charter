// Dictation: a microphone button for any text box.
//
// Uses the browser's Web Speech API. Privacy matters here: in most browsers
// this speech recognition runs on Microsoft's (Edge) or Google's (Chrome)
// servers, so your audio leaves the machine. Newer Chrome versions can
// recognise speech on the device itself ("processLocally"); when that is
// available it is used, and nothing is sent. Otherwise you're asked once before
// the online service is used.
//
// Tip: Windows' own voice typing (press Win + H) works in every text box too.

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const dictationSupported = !!SR;

const LANG = 'en-GB';
const CONSENT_KEY = 'pp-dictation-online-ok';
let localAvailable = null; // null = not checked yet

async function checkLocal() {
  if (localAvailable !== null) return localAvailable;
  localAvailable = false;
  try {
    if (SR && typeof SR.available === 'function') {
      const status = await SR.available({ langs: [LANG], processLocally: true });
      if (status === 'available') localAvailable = true;
      else if ((status === 'downloadable' || status === 'downloading') && typeof SR.install === 'function') {
        localAvailable = await SR.install({ langs: [LANG], processLocally: true });
      }
    }
  } catch { localAvailable = false; }
  return localAvailable;
}

// Spoken commands turned into punctuation and line breaks.
const COMMANDS = [
  [/\s*\bnew paragraph\b\s*/gi, '\n\n'],
  [/\s*\bnew line\b\s*/gi, '\n'],
  [/\s*\bfull stop\b/gi, '.'],
  [/\s*\bcomma\b/gi, ','],
  [/\s*\bquestion mark\b/gi, '?'],
  [/\s*\bexclamation mark\b/gi, '!'],
  [/\s*\bcolon\b/gi, ':'],
  [/\s*\bbullet point\b\s*/gi, '\n• ']
];

function tidy(text) {
  let t = text;
  for (const [re, rep] of COMMANDS) t = t.replace(re, rep);
  // Capitalise after sentence ends and line breaks.
  return t.replace(/(^|[.?!]\s+|\n\s*)([a-z])/g, (m, a, b) => a + b.toUpperCase());
}

let active = null; // { rec, stop }

// Safety limits so dictation can never run away.
const SILENCE_STOP_MS = 60000; // stop after a minute without hearing anything
const MAX_RESTARTS = 200;      // roughly an hour of continuous dictation

// Wraps a textarea with a mic button. Returns the wrapper element.
export function withDictation(textarea) {
  const wrap = document.createElement('div');
  wrap.className = 'dictate-wrap';
  if (!dictationSupported) { wrap.append(textarea); return wrap; }

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'dictate-btn';
  btn.title = 'Dictate (Ctrl+D). Speak to type; say "new line", "full stop", "comma"…';
  btn.setAttribute('aria-label', 'Start dictation');
  btn.textContent = '🎤';
  const status = document.createElement('span');
  status.className = 'dictate-status';
  status.setAttribute('aria-live', 'polite');
  wrap.append(textarea, btn, status);

  btn.addEventListener('click', async () => {
    if (active && active.textarea === textarea) { active.stop(); return; }
    if (active) active.stop();
    await start(textarea, btn, status);
  });
  return wrap;
}

async function start(textarea, btn, status) {
  const local = await checkLocal();
  if (!local && localStorage.getItem(CONSENT_KEY) !== 'yes') {
    const ok = confirm('On-device speech recognition isn\'t available in this browser, so dictation would send your audio to the browser maker\'s speech service (Microsoft for Edge, Google for Chrome) to be turned into text. The text itself stays in this app.\n\nUse online dictation?\n\n(Alternative: press Win + H to use Windows voice typing.)');
    if (!ok) return;
    localStorage.setItem(CONSENT_KEY, 'yes');
  }

  const rec = new SR();
  rec.lang = LANG;
  rec.continuous = true;
  rec.interimResults = true;
  if (local) rec.processLocally = true;

  // Text is inserted at the cursor; interim (still-being-heard) words are shown
  // live and replaced as they're finalised.
  const before = textarea.value.slice(0, textarea.selectionStart ?? textarea.value.length);
  const after = textarea.value.slice(textarea.selectionEnd ?? textarea.value.length);
  let finalText = '';
  let stopped = false;
  let fatal = false;
  let sessionStart = 0;
  let quickEnds = 0;      // sessions that ended almost as soon as they began
  let restarts = 0;
  let lastHeard = Date.now();
  let restartTimer = null;
  let pendingInterim = null;

  const joiner = () => (before && !/\s$/.test(before) ? ' ' : '');
  const write = interim => {
    if (!textarea.isConnected) { stop(); return; }
    const spoken = tidy((finalText + ' ' + interim).trim());
    const insert = spoken ? joiner() + spoken : '';
    textarea.value = before + insert + after;
    const caret = (before + insert).length;
    textarea.setSelectionRange(caret, caret);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  };
  // At most one screen update per frame, however fast results arrive.
  const scheduleWrite = interim => {
    const first = pendingInterim === null;
    pendingInterim = interim;
    if (first) requestAnimationFrame(() => { const i = pendingInterim; pendingInterim = null; write(i); });
  };

  rec.onstart = () => { sessionStart = Date.now(); };
  rec.onresult = e => {
    lastHeard = Date.now();
    quickEnds = 0;
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += ' ' + r[0].transcript.trim();
      else interim += r[0].transcript;
    }
    scheduleWrite(interim);
  };

  // Errors that will just happen again if we retry: stop for good.
  const FATAL = ['not-allowed', 'service-not-allowed', 'audio-capture', 'network', 'language-not-supported', 'bad-grammar', 'phrases-not-supported'];
  rec.onerror = e => {
    if (FATAL.includes(e.error)) { fatal = true; stopped = true; }
    if (e.error === 'aborted' || e.error === 'no-speech') return;
    status.textContent = {
      'not-allowed': 'Microphone blocked. Allow it from the padlock in the address bar.',
      'service-not-allowed': 'This browser won\'t allow dictation here. Try Win + H.',
      'audio-capture': 'No microphone found, or it\'s in use by another app.',
      network: 'Speech service unreachable (are you offline?). Try Win + H.',
      'language-not-supported': 'Language not supported.'
    }[e.error] || `Dictation stopped: ${e.error}`;
  };

  const finish = () => {
    clearTimeout(restartTimer);
    window.removeEventListener('pagehide', stop);
    document.removeEventListener('visibilitychange', onHidden);
    btn.classList.remove('listening');
    btn.setAttribute('aria-label', 'Start dictation');
    if (!fatal) status.textContent = '';
    if (active && active.rec === rec) active = null;
  };

  rec.onend = () => {
    if (stopped || !textarea.isConnected) return finish();
    // Browsers end recognition after a pause; carry on, but never in a tight
    // loop: wait before restarting, and give up if it keeps ending at once,
    // after a long silence, or after many restarts.
    if (Date.now() - sessionStart < 1500) quickEnds++;
    if (quickEnds >= 3) { status.textContent = 'Dictation keeps stopping, so it has been turned off. Try Win + H.'; fatal = true; return finish(); }
    if (Date.now() - lastHeard > SILENCE_STOP_MS) return finish();
    if (++restarts > MAX_RESTARTS) return finish();
    restartTimer = setTimeout(() => {
      if (stopped) return finish();
      try { rec.start(); } catch { finish(); }
    }, 400 + quickEnds * 800);
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(restartTimer);
    try { rec.abort(); } catch { /* already stopped */ }
    finish();
  };
  const onHidden = () => { if (document.visibilityState === 'hidden') stop(); };
  window.addEventListener('pagehide', stop);
  document.addEventListener('visibilitychange', onHidden);

  active = { rec, stop, textarea };
  btn.classList.add('listening');
  btn.setAttribute('aria-label', 'Stop dictation');
  status.textContent = local ? 'Listening (on this device)… press Ctrl+D or click 🎤 to stop' : 'Listening… press Ctrl+D or click 🎤 to stop';
  textarea.focus();
  try { rec.start(); } catch (err) { fatal = true; status.textContent = 'Could not start: ' + err.message; stopped = true; finish(); }
}

export function stopDictation() { if (active) active.stop(); }

// Ctrl+D starts or stops dictation. It stops whatever is listening; otherwise
// it starts in the text box you're in, or the first one in an open form.
// (This replaces the browser's own Ctrl+D "bookmark this page" while Charter
// is open.) `hint` is called with a message when there's nowhere to dictate.
export function initDictationShortcut(hint) {
  // Listen on window in the capture phase so Charter sees Ctrl+D before
  // anything else on the page and can stop Edge's "add to favourites".
  window.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || (e.key || '').toLowerCase() !== 'd') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    if (!dictationSupported) { hint('Dictation isn\'t available in this browser. Try Win + H.'); return; }
    if (active) { active.stop(); return; }
    const focused = document.activeElement;
    let wrap = focused && focused.closest && focused.closest('.dictate-wrap');
    if (!wrap) {
      const dlg = document.querySelector('dialog[open]');
      wrap = dlg && dlg.querySelector('.dictate-wrap');
    }
    const btn = wrap && wrap.querySelector('.dictate-btn');
    if (btn) btn.click();
    else hint('Click in a notes or description box first, then press Ctrl+D to dictate.');
  }, { capture: true });
}
