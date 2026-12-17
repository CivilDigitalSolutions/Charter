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

// Wraps a textarea with a mic button. Returns the wrapper element.
export function withDictation(textarea) {
  const wrap = document.createElement('div');
  wrap.className = 'dictate-wrap';
  if (!dictationSupported) { wrap.append(textarea); return wrap; }

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'dictate-btn';
  btn.title = 'Dictate (speak to type). Say "new line", "full stop", "comma"…';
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
  let before = textarea.value.slice(0, textarea.selectionStart ?? textarea.value.length);
  let after = textarea.value.slice(textarea.selectionEnd ?? textarea.value.length);
  let finalText = '';
  let stopped = false;

  const joiner = () => (before && !/\s$/.test(before) ? ' ' : '');
  const write = interim => {
    const spoken = tidy((finalText + ' ' + interim).trim());
    const insert = spoken ? joiner() + spoken : '';
    textarea.value = before + insert + after;
    const caret = (before + insert).length;
    textarea.setSelectionRange(caret, caret);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  };

  rec.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += ' ' + r[0].transcript.trim();
      else interim += r[0].transcript;
    }
    write(interim);
  };
  rec.onerror = e => {
    const msg = { 'not-allowed': 'Microphone blocked. Allow it in the address bar.', 'no-speech': 'Didn\'t hear anything.', network: 'Online speech service unreachable (are you offline?). Try Win + H.', 'language-not-supported': 'Language not supported.' }[e.error] || `Dictation error: ${e.error}`;
    status.textContent = msg;
  };
  rec.onend = () => {
    // Browsers end recognition after a pause; keep going until the user stops.
    if (!stopped) { try { rec.start(); return; } catch { /* fall through */ } }
    btn.classList.remove('listening');
    btn.setAttribute('aria-label', 'Start dictation');
    if (!status.textContent.startsWith('Dictation error') && !status.textContent.includes('blocked')) status.textContent = '';
    if (active && active.rec === rec) active = null;
  };

  const stop = () => { stopped = true; rec.stop(); };
  active = { rec, stop, textarea };
  btn.classList.add('listening');
  btn.setAttribute('aria-label', 'Stop dictation');
  status.textContent = local ? 'Listening (on this device)… click 🎤 to stop' : 'Listening… click 🎤 to stop';
  textarea.focus();
  try { rec.start(); } catch (err) { status.textContent = 'Could not start: ' + err.message; active = null; btn.classList.remove('listening'); }
}

export function stopDictation() { if (active) active.stop(); }
