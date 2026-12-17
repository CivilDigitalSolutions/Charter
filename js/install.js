// A small pop-up inviting you to install Charter as an app (its own window,
// Start menu / taskbar icon, works offline).
//
// Edge and Chrome fire `beforeinstallprompt` when the site can be installed;
// we hold on to that event and show our own pop-up instead of the browser's
// small address-bar icon. "Not now" hides it for two weeks; "Don't ask again"
// hides it for good. It never shows if Charter is already running as an app.

const KEY = 'charter-install-prompt';
const SNOOZE_DAYS = 14;
const SHOW_DELAY_MS = 4000;

let deferred = null;
let popup = null;

const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  window.matchMedia('(display-mode: window-controls-overlay)').matches ||
  navigator.standalone === true;

function suppressed() {
  const v = localStorage.getItem(KEY);
  if (!v) return false;
  if (v === 'never' || v === 'installed') return true;
  return Date.now() < Number(v);
}

function remember(value) { localStorage.setItem(KEY, value); }

function close() {
  if (!popup) return;
  popup.classList.remove('show');
  const el = popup;
  popup = null;
  setTimeout(() => el.remove(), 250);
}

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text) e.textContent = text;
  return e;
}

function show() {
  if (popup || !deferred || isInstalled() || suppressed()) return;
  // Don't interrupt an open form; try again shortly.
  if (document.querySelector('dialog[open]')) { setTimeout(show, 5000); return; }

  popup = el('aside', { class: 'install-pop', role: 'dialog', 'aria-labelledby': 'installTitle', 'aria-describedby': 'installText' });
  const icon = el('img', { src: 'icons/icon-192.png', alt: '', width: '44', height: '44' });
  const body = el('div', { class: 'install-body' });
  body.append(
    el('h2', { id: 'installTitle' }, 'Install Charter on this computer'),
    el('p', { id: 'installText' }, 'Open it from your desktop, Start menu or taskbar in its own window. It works offline, and your data stays in your project file.'));

  const actions = el('div', { class: 'install-actions' });
  const install = el('button', { type: 'button', class: 'primary' }, 'Install');
  const later = el('button', { type: 'button' }, 'Not now');
  const never = el('button', { type: 'button', class: 'link' }, "Don't ask again");
  actions.append(install, later, never);
  body.append(actions);

  const x = el('button', { type: 'button', class: 'install-x', 'aria-label': 'Close' }, '×');
  popup.append(icon, body, x);

  install.addEventListener('click', async () => {
    const evt = deferred;
    deferred = null;
    close();
    if (!evt) return;
    evt.prompt();
    const { outcome } = await evt.userChoice;
    if (outcome === 'accepted') remember('installed');
    else snooze();
  });
  const snooze = () => remember(String(Date.now() + SNOOZE_DAYS * 86400000));
  later.addEventListener('click', () => { snooze(); close(); });
  x.addEventListener('click', () => { snooze(); close(); });
  never.addEventListener('click', () => { remember('never'); close(); });
  popup.addEventListener('keydown', e => { if (e.key === 'Escape') { snooze(); close(); } });

  document.body.append(popup);
  requestAnimationFrame(() => popup && popup.classList.add('show'));
}

export function initInstallPrompt() {
  if (isInstalled()) return;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); // use our pop-up instead of the browser's mini bar
    deferred = e;
    setTimeout(show, SHOW_DELAY_MS);
  });
  window.addEventListener('appinstalled', () => { remember('installed'); deferred = null; close(); });
}
