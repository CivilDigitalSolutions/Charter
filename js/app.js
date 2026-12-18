import { kvGet, kvSet, kvDel } from './db.js';
import { withDictation, stopDictation, initDictationShortcut } from './dictation.js';
import { initInstallPrompt } from './install.js';
import { officeKind, makeFrame, renderWord, readSheets, showSheet } from './office-preview.js';
import {
  supportsDirectSave, pickNewFile, pickOpenFile, readHandle, lastModifiedOf, writeHandle,
  hasPermission, downloadText, fallbackOpen, readAsDataURL, dataURLToBlob
} from './fileio.js';
import {
  STATUSES, PRIORITIES, RAG, PROCESSES, TOLERANCE_AREAS, COLLECTIONS, CLOSED_STATUSES,
  newWorkspace, newProject, normaliseWorkspace, daysOpen, formatDuration, daysUntil, isOpen,
  savingsTotals, riskScore, riskBand, upcomingItems, todayISO, uid
} from './model.js';
import { PHASES, PHASE_INFO, DRAFTING, phaseOf, stageOf } from './lifecycle.js';
import { initStartup, captureMandate, startupTab, renderBriefPage, lifecycleBadge, lifecycleCell } from './startup.js';
import { initInitiation, initiationTab, renderPidPage } from './initiation-view.js';
import { IP_PHASES } from './initiation.js';

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const state = {
  ws: newWorkspace(),
  handle: null,          // FileSystemFileHandle for the linked project file
  fileName: '',
  permission: false,     // do we currently have write access to the handle?
  lastModified: 0,       // file's lastModified when we last read/wrote it
  dirty: false,          // changes not yet written to the file
  autosave: true,
  lastSavedAt: null
};

const $ = sel => document.querySelector(sel);
const main = $('#main');

// ---------------------------------------------------------------------------
// DOM helpers (built with createElement, so text from the file is never run as HTML)
// ---------------------------------------------------------------------------

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  let value;
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'value') value = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'checked' || k === 'selected' || k === 'disabled' || k === 'hidden') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : String(kid));
  }
  if (value !== undefined) el.value = value;
  return el;
}

const fmtDate = s => s ? new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const fmtMoney = v => (v === '' || v == null || isNaN(+v)) ? '' : '£' + (+v).toLocaleString('en-GB', { maximumFractionDigits: 2 });
const fmtNum = v => (v === '' || v == null || isNaN(+v)) ? '' : (+v).toLocaleString('en-GB', { maximumFractionDigits: 1 });
const fmtSize = b => b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1048576).toFixed(1)} MB`;
const truncate = (s, n = 140) => (s && s.length > n) ? s.slice(0, n - 1) + '…' : (s || '');
const ragClass = r => ({ Green: 'green', Amber: 'amber', Red: 'red' }[r] || 'grey');
const prioClass = p => ({ Critical: 'red', High: 'amber', Medium: 'blue', Low: 'grey' }[p] || 'grey');
const statusClass = s => CLOSED_STATUSES.includes(s) ? 'grey' : s === 'On hold' ? 'amber' : 'blue';
const badge = (text, cls) => text ? h('span', { class: `badge ${cls || 'grey'}` }, text) : '';

function toast(msg, ms = 3500) {
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}

const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
function setPath(obj, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, k) => (o[k] ??= {}), obj)[last] = value;
}

// ---------------------------------------------------------------------------
// Changes, local persistence and saving to the file
// ---------------------------------------------------------------------------

let persistTimer, autosaveTimer;

function change(project, fn) {
  fn();
  if (project) project.modified = new Date().toISOString();
  state.dirty = true;
  clearTimeout(persistTimer);
  persistTimer = setTimeout(persistLocal, 300);
  if (state.autosave && state.handle && state.permission) {
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => saveToFile({ auto: true }), 2000);
  }
  renderStatus();
}

// The working copy always lives in this browser too, so nothing is lost if
// the tab closes before you save to the file.
async function persistLocal() {
  await kvSet('workspace', state.ws);
  await kvSet('meta', { dirty: state.dirty, fileName: state.fileName, lastModified: state.lastModified, autosave: state.autosave, lastSavedAt: state.lastSavedAt });
}

const serialise = () => JSON.stringify(state.ws, null, 1);

async function linkHandle(handle) {
  state.handle = handle;
  state.fileName = handle ? handle.name : state.fileName;
  if (handle) await kvSet('handle', handle); else await kvDel('handle');
}

async function saveToFile({ auto = false } = {}) {
  if (!supportsDirectSave) { if (!auto) downloadCopy(); return; }
  if (!state.handle) { if (!auto) await saveAs(); return; }
  try {
    if (!(await hasPermission(state.handle, !auto))) {
      state.permission = false;
      renderStatus();
      showReconnectBanner();
      return;
    }
    state.permission = true;
    const current = await lastModifiedOf(state.handle);
    if (state.lastModified && current > state.lastModified) {
      if (auto) { showConflictBanner(); return; }
      if (!confirm(`"${state.fileName}" has changed since this browser last opened or saved it (perhaps on another computer).\n\nOverwrite it with the version in this browser?`)) return;
    }
    await writeWorkspace();
    if (!auto) toast(`Saved to ${state.fileName}`);
  } catch (err) {
    if (err.name === 'NotFoundError') {
      toast(`"${state.fileName}" can no longer be found. Choose where to save it.`, 6000);
      if (!auto) await saveAs();
    } else {
      toast('Could not save: ' + err.message, 6000);
    }
  }
}

async function writeWorkspace() {
  state.ws.savedAt = new Date().toISOString();
  state.lastModified = await writeHandle(state.handle, serialise());
  state.dirty = false;
  state.lastSavedAt = new Date();
  hideBanner();
  await persistLocal();
  renderStatus();
}

async function saveAs() {
  if (!supportsDirectSave) return downloadCopy();
  try {
    const handle = await pickNewFile(state.fileName || 'projects.json');
    await linkHandle(handle);
    state.permission = true;
    await writeWorkspace();
    toast(`Saved to ${state.fileName}`);
  } catch (err) {
    if (err.name !== 'AbortError') toast('Could not save: ' + err.message, 6000);
  }
}

function downloadCopy() {
  state.ws.savedAt = new Date().toISOString();
  const name = state.fileName || 'projects.json';
  downloadText(name, serialise());
  state.fileName = name;
  state.dirty = false;
  state.lastSavedAt = new Date();
  persistLocal();
  renderStatus();
  toast('Downloaded a copy. Move it to your OneDrive folder to keep it safe.', 6000);
}

function confirmDiscard() {
  return !state.dirty || confirm('You have changes that have not been saved to a file. Continue and lose them?');
}

async function adoptWorkspace(text, { handle = null, name = '', lastModified = 0 } = {}) {
  const ws = normaliseWorkspace(JSON.parse(text));
  state.ws = ws;
  await linkHandle(handle);
  state.fileName = name || (handle && handle.name) || '';
  state.permission = !!handle;
  state.lastModified = lastModified;
  state.dirty = false;
  state.lastSavedAt = null;
  await persistLocal();
  hideBanner();
  go('#/');
  render();
}

async function openFile() {
  if (!confirmDiscard()) return;
  try {
    if (supportsDirectSave) {
      const { handle, text, lastModified } = await pickOpenFile();
      await adoptWorkspace(text, { handle, lastModified });
    } else {
      const { name, text } = await fallbackOpen($('#fallbackOpen'));
      await adoptWorkspace(text, { name });
    }
    toast(`Opened ${state.fileName}`);
  } catch (err) {
    if (err.name !== 'AbortError' && err.message !== 'No file chosen') toast('Could not open: ' + err.message, 6000);
  }
}

async function newFile() {
  if (!confirmDiscard()) return;
  if (!confirm('Start a new, empty project file? (Projects in the current file stay in that file.)')) return;
  try {
    let handle = null;
    if (supportsDirectSave) handle = await pickNewFile('projects.json');
    state.ws = newWorkspace();
    await linkHandle(handle);
    state.fileName = handle ? handle.name : '';
    if (handle) { state.permission = true; await writeWorkspace(); }
    else { state.dirty = false; await persistLocal(); }
    go('#/');
    render();
  } catch (err) {
    if (err.name !== 'AbortError') toast('Could not create file: ' + err.message, 6000);
  }
}

// Bring in projects from another file without replacing what's here.
async function importProjects() {
  try {
    let text;
    if (supportsDirectSave) ({ text } = await pickOpenFile());
    else ({ text } = await fallbackOpen($('#fallbackOpen')));
    const incoming = normaliseWorkspace(JSON.parse(text)).projects;
    let added = 0, replaced = 0;
    change(null, () => {
      for (const p of incoming) {
        const i = state.ws.projects.findIndex(x => x.id === p.id);
        if (i >= 0) {
          if (confirm(`"${p.name}" is already here. Replace it with the imported copy?`)) { state.ws.projects[i] = p; replaced++; }
        } else { state.ws.projects.push(p); added++; }
      }
    });
    render();
    toast(`Imported ${added} new and replaced ${replaced} project(s).`);
  } catch (err) {
    if (err.name !== 'AbortError' && err.message !== 'No file chosen') toast('Could not import: ' + err.message, 6000);
  }
}

async function exportProject(p) {
  const ws = { ...newWorkspace(), projects: [p], savedAt: new Date().toISOString() };
  const text = JSON.stringify(ws, null, 1);
  const name = (p.name || 'project').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') + '.json';
  if (supportsDirectSave) {
    try {
      const handle = await pickNewFile(name);
      await writeHandle(handle, text);
      toast(`Exported to ${handle.name}`);
    } catch (err) { if (err.name !== 'AbortError') toast('Could not export: ' + err.message, 6000); }
  } else downloadText(name, text);
}

// Checks whether the linked file was changed elsewhere (e.g. synced from
// another machine by OneDrive) and loads it if this browser has no changes.
async function syncFromFile() {
  if (!state.handle) return;
  try {
    const { text, lastModified } = await readHandle(state.handle);
    if (!state.lastModified || lastModified > state.lastModified) {
      if (!state.dirty) {
        const ws = normaliseWorkspace(JSON.parse(text));
        state.ws = ws;
        state.lastModified = lastModified;
        await persistLocal();
        render();
        if (state.lastModified) toast(`Loaded the latest version of ${state.fileName}.`);
      } else {
        showConflictBanner();
      }
    }
  } catch (err) {
    if (err.name === 'NotFoundError') showBanner(`The linked file "${state.fileName}" can't be found (moved or renamed?).`, [['Open a file', openFile], ['Save as…', saveAs]]);
    else toast('Could not read the project file: ' + err.message, 6000);
  }
}

async function reconnect() {
  if (await hasPermission(state.handle, true)) {
    state.permission = true;
    hideBanner();
    await syncFromFile();
    renderStatus();
    if (state.dirty && state.autosave) saveToFile({ auto: true });
  }
}

// ---------------------------------------------------------------------------
// Banner and status
// ---------------------------------------------------------------------------

function showBanner(text, actions = []) {
  const b = $('#banner');
  b.replaceChildren(h('span', {}, text), ...actions.map(([label, fn, cls]) => h('button', { type: 'button', class: cls || '', onclick: fn }, label)));
  b.hidden = false;
}
function hideBanner() { $('#banner').hidden = true; }

function showReconnectBanner() {
  showBanner(`Your project file "${state.fileName}" is linked. Your browser needs your OK to read and save it again.`,
    [['Reconnect', reconnect, 'primary'], ['Open a different file', openFile]]);
}

function showConflictBanner() {
  showBanner(`"${state.fileName}" was changed somewhere else, and this browser also has unsaved changes.`, [
    ['Load the file (discard changes here)', async () => {
      const { text, lastModified } = await readHandle(state.handle);
      await adoptWorkspace(text, { handle: state.handle, lastModified });
      toast('Loaded the version from the file.');
    }],
    ['Keep mine and overwrite the file', async () => { await writeWorkspace(); toast('File overwritten.'); }, 'danger'],
    ['Save mine as a new file', saveAs]
  ]);
}

function renderStatus() {
  const el = $('#fileStatus');
  let dot, text;
  if (!state.fileName) {
    dot = 'none';
    text = state.ws.projects.length ? 'Not saved to a file yet: data is only in this browser.' : 'No project file. Create or open one.';
  } else if (state.handle && !state.permission) {
    dot = 'dirty'; text = `${state.fileName}: needs reconnecting`;
  } else if (state.dirty) {
    dot = 'dirty'; text = `${state.fileName}: unsaved changes`;
  } else {
    dot = 'saved';
    const when = state.lastSavedAt ? ` at ${state.lastSavedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : '';
    text = supportsDirectSave ? `${state.fileName}: saved${when}` : `${state.fileName}: copy downloaded${when}`;
  }
  el.replaceChildren(h('span', { class: `dot ${dot}` }), text);
  el.title = supportsDirectSave
    ? 'Changes are kept in this browser and written to your project file.'
    : 'This browser cannot save directly to a file. Save downloads a copy.';
  $('#btnSaveAs').hidden = !supportsDirectSave;
  $('#btnSave').textContent = supportsDirectSave ? 'Save' : 'Download file';
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------

function go(hash) { if (location.hash !== hash) location.hash = hash; else render(); }
function route() {
  const [, kind, id, tab, sub] = (location.hash || '#/').split('/');
  return { kind: kind || 'dashboard', id, tab: tab || '', sub };
}
const findProject = id => state.ws.projects.find(p => p.id === id);

let lastPage = '';
function render() {
  stopDictation();
  // The main area scrolls on its own now, so go back to the top when you
  // open a different page or tab (but not when the same page redraws).
  const page = location.hash || '#/';
  if (page !== lastPage) { main.scrollTop = 0; lastPage = page; }
  renderStatus();
  renderSidebar();
  const r = route();
  document.querySelectorAll('[data-nav]').forEach(b => b.classList.toggle('active', r.kind === 'dashboard'));
  if (r.kind === 'project' && findProject(r.id)) renderProject(findProject(r.id), r.tab, r.sub);
  else if (r.kind === 'report' && findProject(r.id)) renderReport(findProject(r.id));
  else if (r.kind === 'brief' && findProject(r.id)) renderBriefPage(main, findProject(r.id));
  else if (r.kind === 'pid' && findProject(r.id)) renderPidPage(main, findProject(r.id));
  else renderDashboard();
}

// ---------------------------------------------------------------------------
// Sidebar
// ---------------------------------------------------------------------------

const prioRank = p => { const i = PRIORITIES.indexOf(p); return i < 0 ? 9 : i; };
function sortedProjects() {
  return state.ws.projects.slice().sort((a, b) =>
    (isOpen(b) - isOpen(a)) || (prioRank(a.priority) - prioRank(b.priority)) || a.name.localeCompare(b.name));
}

function renderSidebar() {
  const q = $('#projectSearch').value.trim().toLowerCase();
  const r = route();
  const list = $('#projectList');
  const items = sortedProjects().filter(p => !q || `${p.name} ${p.reference} ${p.lead}`.toLowerCase().includes(q));
  list.replaceChildren(...items.map(p => h('li', {},
    h('button', { type: 'button', class: r.id === p.id ? 'active' : '', onclick: () => go(`#/project/${p.id}`) },
      h('span', { class: 'pl-name' }, p.name || 'Untitled'),
      h('span', { class: 'pl-meta' }, `${['SU', 'IP'].includes(stageOf(p)) ? phaseOf(p) : p.status} · ${p.priority} · ${daysOpen(p) ?? '—'} days`)))));
  if (!items.length) list.append(h('li', { class: 'empty' }, state.ws.projects.length ? 'No matches' : 'No projects yet'));
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

function renderDashboard() {
  const projects = state.ws.projects;
  const open = projects.filter(isOpen);
  const soon = [];
  for (const p of open) for (const it of upcomingItems(p)) {
    const d = daysUntil(it.date);
    if (d <= 30) soon.push({ ...it, d, p });
  }
  soon.sort((a, b) => a.d - b.d);
  const overdue = soon.filter(i => i.d < 0).length;
  const totals = projects.reduce((t, p) => {
    const s = savingsTotals(p);
    t.he += s.hoursExpected; t.hr += s.hoursRealised; t.ce += s.costExpected; t.cr += s.costRealised; return t;
  }, { he: 0, hr: 0, ce: 0, cr: 0 });
  const mandates = projects.filter(p => phaseOf(p) === PHASES.MANDATE).length;
  const drafting = projects.filter(p => DRAFTING.includes(phaseOf(p))).length;
  const initiating = projects.filter(p => [PHASES.APPROVED, IP_PHASES.INITIATING, IP_PHASES.PID_REVISIONS].includes(phaseOf(p))).length;
  const awaiting = projects.filter(p => [PHASES.AWAITING, IP_PHASES.AWAITING_PID].includes(phaseOf(p))).length;
  const avgOpen = open.length ? Math.round(open.reduce((s, p) => s + (daysOpen(p) || 0), 0) / open.length) : 0;

  const stat = (v, l, cls) => h('div', { class: 'stat' }, h('div', { class: `v ${cls || ''}` }, v), h('div', { class: 'l' }, l));

  main.replaceChildren(
    h('div', { class: 'project-head' },
      h('div', {}, h('h1', {}, 'Dashboard'), h('div', { class: 'sub' }, state.fileName ? `File: ${state.fileName}` : 'No file linked yet')),
      h('div', { class: 'no-print' },
        h('button', { type: 'button', onclick: importProjects }, 'Import projects…'), ' ',
        h('button', { type: 'button', class: 'primary', onclick: addProject }, '+ New mandate'))),
    projects.length ? '' : welcome(),
    h('div', { class: 'stats' },
      stat(open.length, 'Open projects'),
      stat(projects.length - open.length, 'Closed / cancelled'),
      stat(mandates, 'Mandates (ideas not yet started up)'),
      stat(drafting, 'In start-up (SU)'),
      stat(initiating, 'In initiation (IP)'),
      stat(awaiting, 'Awaiting a gate decision (SU or PID)'),
      stat(overdue, 'Overdue items', overdue ? 'overdue' : ''),
      stat(soon.length - overdue, 'Due in next 30 days'),
      stat(avgOpen, 'Average days open (open projects)'),
      stat(`${fmtNum(totals.hr)} / ${fmtNum(totals.he)}`, 'Hours saved per year: realised / expected'),
      stat(`${fmtMoney(totals.cr) || '£0'} / ${fmtMoney(totals.ce) || '£0'}`, 'Cost saved per year: realised / expected')),
    h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', {}, 'Projects')),
      projects.length ? h('div', { class: 'table-wrap' }, h('table', {},
        h('thead', {}, h('tr', {}, ['Project', 'Status', 'Lifecycle (PRINCE2)', 'RAG', 'Priority', 'Lead', 'Stage / process', 'Days open', 'Deadline', 'Latest update'].map(t => h('th', {}, t)))),
        h('tbody', {}, sortedProjects().map(p => {
          const last = latest(p.updates, 'date');
          const dl = daysUntil(p.dates.deadline);
          return h('tr', { class: 'clickable', onclick: () => go(`#/project/${p.id}`) },
            h('td', {}, h('strong', {}, p.name), p.reference ? h('div', { class: 'muted' }, p.reference) : ''),
            h('td', {}, badge(p.status, statusClass(p.status))),
            h('td', {}, lifecycleCell(p)),
            h('td', {}, badge(p.rag, ragClass(p.rag))),
            h('td', {}, badge(p.priority, prioClass(p.priority))),
            h('td', {}, p.lead),
            h('td', {}, p.currentStage || '', h('div', { class: 'muted' }, (p.process || '').replace(/ \(.*\)/, ''))),
            h('td', {}, daysOpen(p) ?? '—'),
            h('td', { class: isOpen(p) && dl != null && dl < 0 ? 'overdue' : '' }, fmtDate(p.dates.deadline)),
            h('td', {}, last ? `${fmtDate(last.date)}: ${truncate(last.summary, 80)}` : h('span', { class: 'muted' }, 'None')));
        })))) : h('p', { class: 'empty' }, 'No projects yet.')),
    h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', {}, 'Overdue and coming up (next 30 days)')),
      soon.length ? h('div', { class: 'table-wrap' }, h('table', {},
        h('thead', {}, h('tr', {}, ['Date', 'When', 'Project', 'Item', 'Type'].map(t => h('th', {}, t)))),
        h('tbody', {}, soon.map(i => h('tr', { class: 'clickable', onclick: () => go(`#/project/${i.p.id}`) },
          h('td', {}, fmtDate(i.date)),
          h('td', { class: i.d < 0 ? 'overdue' : '' }, i.d < 0 ? `${-i.d} days overdue` : i.d === 0 ? 'Today' : `in ${i.d} days`),
          h('td', {}, i.p.name), h('td', {}, i.label), h('td', {}, i.kind)))))) : h('p', { class: 'empty' }, 'Nothing due in the next 30 days.'))
  );
}

function welcome() {
  return h('div', { class: 'card welcome' },
    h('h2', {}, 'Getting started'),
    h('p', {}, 'This planner runs entirely in your browser. It never sends your data anywhere. Your projects are kept in one project file that you choose, for example in your OneDrive folder or a SharePoint library synced to File Explorer.'),
    h('ol', {},
      h('li', {}, h('strong', {}, 'New file'), ' creates your project file. Pick a folder in OneDrive (or a synced SharePoint folder).'),
      h('li', {}, h('strong', {}, '+ New'), ' captures a project mandate (the raw idea). Promote it to Starting Up to draft the PRINCE2 start-up products and take it to the project board. Everything you add is saved to that file' + (supportsDirectSave ? ' automatically.' : ' when you click Download file.')),
      h('li', {}, 'On another computer, open this page and click ', h('strong', {}, 'Open file'), ' to carry on from the same file.')),
    supportsDirectSave ? '' : h('p', { class: 'hint' }, 'Your browser cannot save straight back to a file. Use Microsoft Edge or Google Chrome for automatic saving. In this browser, Save downloads a copy for you to move into OneDrive.'));
}

const latest = (arr, key) => arr.slice().sort((a, b) => (b[key] || '').localeCompare(a[key] || ''))[0];

// New projects start as a PRINCE2 mandate (see startup.js).
function addProject() { captureMandate(); }

function nudgeToSave() {
  if (!state.fileName && supportsDirectSave) {
    showBanner('This project is only in this browser so far. Save it to a project file in your OneDrive so you can open it elsewhere.', [['Save as…', saveAs, 'primary']]);
  }
}

// ---------------------------------------------------------------------------
// Project view
// ---------------------------------------------------------------------------

const TABS = [
  ['overview', 'Overview'],
  ['startup', 'Start-up (SU)'],
  ['initiation', 'Initiation (IP)'],
  ['business', 'Business case', p => p.benefits.length],
  ['plans', 'Plans & timeline', p => p.stages.length + p.deadlines.length],
  ['updates', 'Progress', p => p.updates.length],
  ['meetings', 'Meetings', p => p.meetings.length],
  ['stakeholders', 'Team & stakeholders', p => p.stakeholders.length],
  ['risks', 'Risks', p => p.risks.filter(r => r.status !== 'Closed').length],
  ['issues', 'Issues', p => p.issues.filter(i => i.status !== 'Closed').length],
  ['quality', 'Quality', p => p.quality.length],
  ['lessons', 'Lessons', p => p.lessons.length],
  ['documents', 'Documents', p => p.documents.length],
  ['notes', 'Notes', p => p.notes.length]
];

function renderProject(p, tab, sub) {
  // Projects still in start-up open on the SU workspace; the rest on the overview.
  if (!tab) tab = (PHASE_INFO[phaseOf(p)] || {}).tab || 'overview';
  const header = h('div', { id: 'projHeader' });
  fillHeader(header, p);
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, TABS.map(([key, label, count]) => {
    const n = count ? count(p) : 0;
    return h('button', { type: 'button', role: 'tab', class: key === tab ? 'active' : '', 'aria-selected': key === tab ? 'true' : 'false', onclick: () => go(`#/project/${p.id}/${key}`) },
      label, n ? h('span', { class: 'count' }, n) : '');
  }));
  const body = h('div', {});
  const views = {
    overview: () => overviewTab(p),
    startup: () => startupTab(p, sub),
    initiation: () => initiationTab(p, sub),
    business: () => businessTab(p),
    plans: () => plansTab(p),
    stakeholders: () => collectionCard(p, 'stakeholders')
  };
  body.append(views[tab] ? views[tab]() : COLLECTIONS[tab] ? collectionCard(p, tab) : overviewTab(p));
  main.replaceChildren(header, tabs, body);
}

function fillHeader(el, p) {
  const dl = daysUntil(p.dates.deadline);
  el.replaceChildren(h('div', { class: 'project-head' },
    h('div', {},
      h('h1', {}, p.name || 'Untitled'),
      h('div', { class: 'sub' },
        p.reference ? h('span', {}, p.reference) : '',
        badge(p.status, statusClass(p.status)), lifecycleBadge(p), badge(`RAG: ${p.rag}`, ragClass(p.rag)), badge(`${p.priority} priority`, prioClass(p.priority)),
        h('span', {}, `Open ${formatDuration(daysOpen(p))}`),
        p.dates.deadline && isOpen(p) ? h('span', { class: dl < 0 ? 'overdue' : '' }, dl < 0 ? `Deadline passed ${-dl} days ago` : `${dl} days to deadline`) : '')),
    h('div', { class: 'no-print' },
      h('button', { type: 'button', onclick: () => go(`#/report/${p.id}`) }, 'Highlight report'), ' ',
      h('button', { type: 'button', onclick: () => exportProject(p) }, 'Export project'), ' ',
      h('button', { type: 'button', class: 'danger', onclick: () => deleteProject(p) }, 'Delete'))));
}

function deleteProject(p) {
  if (!confirm(`Delete "${p.name}" and everything recorded against it? This can't be undone once the file is saved.`)) return;
  change(null, () => { state.ws.projects = state.ws.projects.filter(x => x !== p); });
  go('#/');
}

// A form control bound straight to a project property. Typing updates the
// data without redrawing the page, so focus isn't lost.
function bound(p, path, { type = 'text', options, label, hint, cls, onAfter, placeholder } = {}) {
  const id = 'f_' + path.replace(/\./g, '_');
  let input;
  const val = getPath(p, path) ?? '';
  if (type === 'select') input = h('select', { id, value: val }, options.map(o => h('option', { value: o }, o)));
  else if (type === 'textarea') input = h('textarea', { id, value: val, placeholder });
  else input = h('input', { id, type, value: val, placeholder });
  const control = type === 'textarea' ? withDictation(input) : input;
  const update = () => {
    change(p, () => setPath(p, path, input.value));
    fillHeader($('#projHeader'), p);
    renderSidebar();
    if (onAfter) onAfter(input.value);
  };
  input.addEventListener(type === 'select' || type === 'date' ? 'change' : 'input', update);
  return h('div', { class: cls || '' }, h('label', { for: id }, label), control, hint ? h('p', { class: 'hint' }, hint) : '');
}

// ---- Microsoft Teams --------------------------------------------------------
// Teams links can open a chat with someone, but only by email address; there
// is no link that searches by name. So: use the email if we can find one (typed
// in the field, or from a stakeholder with that name), otherwise open Teams and
// copy the name for you to paste into Teams' search (Ctrl+E).

const EMAIL_RE = /[^\s<>()"',;]+@[^\s<>()"',;]+\.[a-z]{2,}/i;

function findEmailFor(text) {
  const t = (text || '').trim();
  if (!t) return '';
  const direct = t.match(EMAIL_RE);
  if (direct) return direct[0];
  const name = t.toLowerCase();
  for (const proj of state.ws.projects) {
    for (const s of proj.stakeholders) {
      if ((s.name || '').trim().toLowerCase() === name && EMAIL_RE.test(s.email || '')) return s.email.match(EMAIL_RE)[0];
    }
  }
  return '';
}

// mode is 'chat' or 'call'. Both are Microsoft's documented Teams deep links;
// they open the Teams app (or Teams on the web) and need an email address.
const TEAMS_LINKS = {
  chat: email => 'https://teams.microsoft.com/l/chat/0/0?users=' + encodeURIComponent(email),
  call: email => 'https://teams.microsoft.com/l/call/0/0?users=' + encodeURIComponent(email)
};

function openTeamsFor(text, mode = 'chat') {
  const t = (text || '').trim();
  if (!t) { toast('Type a name or email in the Lead box first.'); return; }
  const email = findEmailFor(t);
  if (email) {
    window.open(TEAMS_LINKS[mode](email), '_blank', 'noopener');
    if (mode === 'call') toast(`Starting a Teams call with ${email}. Teams may ask you to confirm.`, 5000);
    return;
  }
  // No email: Teams can't be pointed at a person by name, so open Teams and
  // copy the name for its search box.
  const name = t.replace(EMAIL_RE, '').trim() || t;
  const what = mode === 'call' ? 'then press Call on their profile' : 'then open the chat';
  const launch = () => { const a = h('a', { href: 'msteams:' }); document.body.append(a); a.click(); a.remove(); };
  navigator.clipboard.writeText(name)
    .then(() => toast(`"${name}" copied. In Teams press Ctrl+E, then Ctrl+V to find them, ${what}.`, 8000))
    .catch(() => toast(`In Teams press Ctrl+E and search for "${name}", ${what}.`, 8000))
    .finally(launch);
}

function leadField(p) {
  const field = bound(p, 'lead', { label: 'Lead (who is running the work)' });
  const input = field.querySelector('input');
  const hint = h('p', { class: 'hint' });
  const chat = h('button', { type: 'button', class: 'teams-btn', title: 'Open a Teams chat with this person', onclick: () => openTeamsFor(input.value, 'chat') }, '💬 Chat');
  const call = h('button', { type: 'button', class: 'teams-btn', title: 'Start a Teams voice call with this person', onclick: () => openTeamsFor(input.value, 'call') }, '📞 Call');
  const refresh = () => {
    const v = input.value.trim();
    const email = findEmailFor(v);
    chat.disabled = call.disabled = !v;
    hint.textContent = !v ? ''
      : email ? `Chat and Call use ${email} in Teams.`
      : 'No email found, so Teams opens with the name copied for its search. Add an email (here, or on Team & stakeholders) to chat or call directly.';
  };
  input.addEventListener('input', refresh);
  refresh();
  const row = h('div', { class: 'input-with-button' });
  input.replaceWith(row);
  row.append(input, chat, call);
  field.append(hint);
  return field;
}

function overviewTab(p) {
  const calc = h('div', { class: 'card', id: 'calcPanel' });
  const fillCalc = () => {
    const s = savingsTotals(p);
    const openRisks = p.risks.filter(r => r.status !== 'Closed');
    const highRisks = openRisks.filter(r => riskScore(r) >= 15).length;
    const last = latest(p.updates, 'date');
    const next = upcomingItems(p).filter(i => daysUntil(i.date) >= 0)[0];
    calc.replaceChildren(
      h('h2', {}, 'At a glance'),
      h('div', { class: 'stats' },
        h('div', { class: 'stat' }, h('div', { class: 'v' }, daysOpen(p) ?? '—'), h('div', { class: 'l' }, CLOSED_STATUSES.includes(p.status) ? 'Days the project was open' : 'Days open so far')),
        h('div', { class: 'stat' }, h('div', { class: 'v' }, p.dates.plannedEnd ? (daysUntil(p.dates.plannedEnd)) : '—'), h('div', { class: 'l' }, 'Days to planned end')),
        h('div', { class: 'stat' }, h('div', { class: 'v' }, `${openRisks.length}${highRisks ? ` (${highRisks} high)` : ''}`), h('div', { class: 'l' }, 'Open risks')),
        h('div', { class: 'stat' }, h('div', { class: 'v' }, p.issues.filter(i => i.status !== 'Closed').length), h('div', { class: 'l' }, 'Open issues')),
        h('div', { class: 'stat' }, h('div', { class: 'v' }, `${fmtNum(s.hoursRealised) || 0} / ${fmtNum(s.hoursExpected) || 0}`), h('div', { class: 'l' }, 'Hours saved/yr: realised / expected')),
        h('div', { class: 'stat' }, h('div', { class: 'v' }, `${fmtMoney(s.costRealised) || '£0'} / ${fmtMoney(s.costExpected) || '£0'}`), h('div', { class: 'l' }, 'Cost saved/yr: realised / expected'))),
      h('p', {}, h('strong', {}, 'Latest update: '), last ? `${fmtDate(last.date)}: ${last.summary}` : h('span', { class: 'muted' }, 'None yet')),
      h('p', {}, h('strong', {}, 'Next date: '), next ? `${fmtDate(next.date)}: ${next.label} (${next.kind})` : h('span', { class: 'muted' }, 'Nothing scheduled')));
  };
  fillCalc();

  const onStatus = v => {
    if (CLOSED_STATUSES.includes(v) && !p.dates.closed) change(p, () => { p.dates.closed = todayISO(); });
    render();
  };

  return h('div', {},
    calc,
    h('div', { class: 'card' }, h('h2', {}, 'Project details'),
      h('div', { class: 'grid cols-2' },
        bound(p, 'name', { label: 'Project name' }),
        bound(p, 'reference', { label: 'Reference / ID', placeholder: 'e.g. PRJ-2026-014' }),
        bound(p, 'status', { type: 'select', options: STATUSES, label: 'Status', onAfter: onStatus }),
        bound(p, 'rag', { type: 'select', options: RAG, label: 'Overall RAG status' }),
        bound(p, 'priority', { type: 'select', options: PRIORITIES, label: 'Priority' }),
        leadField(p),
        bound(p, 'priorityRationale', { type: 'textarea', label: 'Why this priority?', cls: 'span-all', hint: 'The rationale: urgency, risk of not doing it, strategic fit, legal or regulatory drivers.' }),
        bound(p, 'description', { type: 'textarea', label: 'Description', cls: 'span-all', hint: 'What the project will deliver and its scope (the project brief / mandate).' }))),
    h('div', { class: 'card' }, h('h2', {}, 'Timeframe'),
      h('div', { class: 'grid cols-3' },
        bound(p, 'dates.opened', { type: 'date', label: 'Date opened', hint: 'Days open is counted from here.', onAfter: fillCalc }),
        bound(p, 'dates.plannedStart', { type: 'date', label: 'Planned start' }),
        bound(p, 'dates.plannedEnd', { type: 'date', label: 'Planned end', onAfter: fillCalc }),
        bound(p, 'dates.deadline', { type: 'date', label: 'Hard deadline', onAfter: fillCalc }),
        bound(p, 'dates.closed', { type: 'date', label: 'Date closed', hint: 'Set automatically when the status becomes Closed or Cancelled.', onAfter: fillCalc }))),
    h('div', { class: 'card' }, h('h2', {}, 'PRINCE2 position'),
      h('div', { class: 'grid cols-2' },
        bound(p, 'process', { type: 'select', options: PROCESSES, label: 'Current PRINCE2 process' }),
        bound(p, 'currentStage', { label: 'Current management stage', placeholder: 'e.g. Stage 2: Build' })),
      h('p', { class: 'hint' }, 'Define the stages on the Plans & timeline tab, and record tolerances on the Business case tab.')));
}

function businessTab(p) {
  const s = savingsTotals(p);
  return h('div', {},
    h('div', { class: 'card' }, h('h2', {}, 'Business case'),
      h('p', { class: 'hint' }, 'PRINCE2 principle: continued business justification. Keep this up to date and revisit it at each stage boundary.'),
      h('div', { class: 'grid cols-2' },
        bound(p, 'businessCase.reasons', { type: 'textarea', label: 'Reasons (why are we doing this?)', cls: 'span-all' }),
        bound(p, 'businessCase.options', { type: 'textarea', label: 'Options considered (including "do nothing")', cls: 'span-all' }),
        bound(p, 'businessCase.expectedBenefits', { type: 'textarea', label: 'Expected benefits', cls: 'span-all' }),
        bound(p, 'businessCase.expectedCost', { type: 'number', label: 'Expected one-off cost (£)' }),
        bound(p, 'businessCase.runningCost', { type: 'number', label: 'Running costs (£ per year)' }),
        bound(p, 'businessCase.actualCost', { type: 'number', label: 'Actual cost to date (£)' }),
        bound(p, 'businessCase.timescale', { label: 'Timescale' }),
        bound(p, 'businessCase.costBasis', { type: 'textarea', label: 'Cost basis and breakdown', cls: 'span-all' }),
        bound(p, 'businessCase.majorRisks', { type: 'textarea', label: 'Major risks', cls: 'span-all' }),
        bound(p, 'businessCase.investmentAppraisal', { type: 'textarea', label: 'Investment appraisal / value for money', cls: 'span-all' }))),
    h('div', { class: 'stats' },
      h('div', { class: 'stat' }, h('div', { class: 'v' }, fmtNum(s.hoursExpected) || 0), h('div', { class: 'l' }, 'Hours saved per year (expected)')),
      h('div', { class: 'stat' }, h('div', { class: 'v' }, fmtNum(s.hoursRealised) || 0), h('div', { class: 'l' }, 'Hours saved per year (realised)')),
      h('div', { class: 'stat' }, h('div', { class: 'v' }, fmtMoney(s.costExpected) || '£0'), h('div', { class: 'l' }, 'Cost saved per year (expected)')),
      h('div', { class: 'stat' }, h('div', { class: 'v' }, fmtMoney(s.costRealised) || '£0'), h('div', { class: 'l' }, 'Cost saved per year (realised)'))),
    collectionCard(p, 'benefits'),
    h('div', { class: 'card' }, h('h2', {}, 'Tolerances'),
      h('p', { class: 'hint' }, 'PRINCE2 principle: manage by exception. How far each area can stray from plan before it must be escalated to the project board.'),
      h('div', { class: 'grid cols-3' }, TOLERANCE_AREAS.map(a =>
        bound(p, `tolerances.${a}`, { label: a[0].toUpperCase() + a.slice(1), placeholder: { time: 'e.g. ± 2 weeks', cost: 'e.g. ± 10% / £5,000', scope: 'e.g. must-haves only', quality: 'e.g. zero critical defects', risk: 'e.g. no risk scoring ≥ 20', benefits: 'e.g. no less than 90%' }[a] })))));
}

function plansTab(p) {
  return h('div', {},
    h('div', { class: 'card' }, h('h2', {}, 'Timeline'), gantt(p)),
    collectionCard(p, 'stages'),
    collectionCard(p, 'deadlines'));
}

function gantt(p) {
  const rows = [];
  for (const s of p.stages.slice().sort((a, b) => (a.start || '').localeCompare(b.start || ''))) {
    if (s.start || s.end) rows.push({ label: s.name, start: s.start || s.end, end: s.end || s.start, done: s.status === 'Complete' });
  }
  for (const d of p.deadlines.slice().sort((a, b) => (a.due || '').localeCompare(b.due || ''))) {
    if (d.due) rows.push({ label: d.title, start: d.due, end: d.due, milestone: true, done: d.done });
  }
  if (p.dates.deadline) rows.push({ label: 'Project deadline', start: p.dates.deadline, end: p.dates.deadline, milestone: true });
  if (!rows.length) return h('p', { class: 'empty' }, 'Add stages and milestones below to see them on a timeline.');

  const dates = rows.flatMap(r => [r.start, r.end]).concat([todayISO(), p.dates.plannedStart, p.dates.plannedEnd].filter(Boolean)).sort();
  const t0 = new Date(dates[0] + 'T00:00:00').getTime();
  const t1 = new Date(dates[dates.length - 1] + 'T00:00:00').getTime() + 86400000;
  const pos = s => ((new Date(s + 'T00:00:00').getTime() - t0) / (t1 - t0)) * 100;
  const todayPos = pos(todayISO());

  return h('div', { class: 'gantt' },
    h('div', { class: 'gantt-scale' }, h('div', {}), h('div', {}, h('span', {}, fmtDate(dates[0])), h('span', {}, fmtDate(dates[dates.length - 1])))),
    rows.map(r => {
      const bar = h('div', { class: `gantt-bar${r.done ? ' done' : ''}${r.milestone ? ' milestone' : ''}`, title: `${r.label}: ${fmtDate(r.start)}${r.end !== r.start ? ' – ' + fmtDate(r.end) : ''}` });
      bar.style.left = pos(r.start) + '%';
      if (!r.milestone) bar.style.width = Math.max(0.5, pos(r.end) - pos(r.start) + (100 * 86400000) / (t1 - t0)) + '%';
      const today = h('div', { class: 'gantt-today', title: 'Today' });
      today.style.left = todayPos + '%';
      return h('div', { class: 'gantt-row' }, h('div', { title: r.label }, truncate(r.label, 28)), h('div', { class: 'gantt-track' }, bar, today));
    }));
}

// ---------------------------------------------------------------------------
// Generic registers (tables + add/edit forms built from model.js)
// ---------------------------------------------------------------------------

function sortItems(key, items) {
  const def = COLLECTIONS[key];
  const get = def.sort === 'score' ? riskScore : i => (i[def.sort] ?? '');
  const sorted = items.slice().sort((a, b) => {
    const x = get(a), y = get(b);
    return typeof x === 'number' ? x - y : String(x).localeCompare(String(y));
  });
  return def.desc ? sorted.reverse() : sorted;
}

function collectionCard(p, key) {
  const def = COLLECTIONS[key];
  const items = sortItems(key, p[key]);
  let cols = def.fields.filter(f => f.list);
  if (key === 'risks') cols = [...cols.slice(0, 4), { key: '_score', label: 'Score' }, ...cols.slice(4)];

  const table = items.length ? h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, cols.map(f => h('th', {}, f.label)))),
    h('tbody', {}, items.map(item => h('tr', { class: 'clickable', onclick: () => editItem(p, key, item) },
      cols.map(f => cell(f, item))))))) : h('p', { class: 'empty' }, `No ${def.title.toLowerCase()} yet.`);

  const feed = (key === 'updates' && items.length) ? h('ul', { class: 'feed' }, items.slice(0, 5).map(u => h('li', { class: ragClass(u.rag) },
    h('div', { class: 'when' }, `${fmtDate(u.date)}${u.author ? ' · ' + u.author : ''}${u.percent !== '' && u.percent != null ? ` · ${u.percent}% complete` : ''}`),
    h('div', { class: 'body' }, u.summary),
    u.done ? h('div', { class: 'body muted' }, 'Done: ' + u.done) : '',
    u.next ? h('div', { class: 'body muted' }, 'Next: ' + u.next) : ''))) : '';

  return h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', {}, def.title),
      h('button', { type: 'button', class: 'primary small no-print', onclick: () => editItem(p, key, null) }, `+ Add ${def.singular}`)),
    def.help ? h('p', { class: 'hint' }, def.help) : '',
    feed ? h('h3', { style: 'margin-top:.75rem' }, 'Recent') : '', feed,
    feed ? h('h3', {}, 'All updates') : '',
    table);
}

function cell(f, item) {
  const v = item[f.key];
  if (f.key === '_score') { const s = riskScore(item); return h('td', {}, badge(String(s || '—'), riskBand(s))); }
  if (f.badge) return h('td', {}, badge(v, ragClass(v)));
  switch (f.type) {
    case 'date': {
      const overdue = f.due && v && !item.done && item.status !== 'Closed' && daysUntil(v) < 0;
      return h('td', { class: overdue ? 'overdue' : '' }, fmtDate(v));
    }
    case 'checkbox': return h('td', {}, v ? '✓' : '');
    case 'number': return h('td', {}, f.money ? fmtMoney(v) : fmtNum(v));
    case 'link': return h('td', {}, linkView(v));
    case 'file': return h('td', {}, v ? attachmentView(v) : '');
    case 'textarea': return h('td', { class: 'pre' }, truncate(v));
    default: return h('td', {}, v ?? '');
  }
}

function linkView(v) {
  if (!v) return '';
  const stop = e => e.stopPropagation();
  if (/^https?:\/\//i.test(v)) {
    return h('a', { href: v, target: '_blank', rel: 'noopener noreferrer', onclick: stop, title: v }, 'Open link');
  }
  // Browsers won't open local paths from a web page, so offer to copy the path
  // for pasting into File Explorer instead.
  return h('span', { class: 'attach' }, h('span', { class: 'chip', title: v }, truncate(v, 40)),
    h('button', { type: 'button', class: 'small', onclick: e => { stop(e); copyText(v); } }, 'Copy path'));
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Path copied. Paste it into File Explorer\'s address bar.'); }
  catch { prompt('Copy this path:', text); }
}

// ---- Attachments ------------------------------------------------------------
// Attached files live inside the project file. "View" shows the ones a browser
// can display (PDF, images, plain text) inside Charter: no new tab, nothing
// downloaded. "Save copy…" writes the original file, with its real name, to a
// folder you choose. Office files (Word, Excel…) can't be shown in a browser,
// Word and Excel files are drawn by bundled libraries (see office-preview.js);
// anything else (PowerPoint, email…) has Save copy, or link to the SharePoint copy.

const EXT_TYPES = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml', txt: 'text/plain', csv: 'text/csv',
  md: 'text/plain', log: 'text/plain', json: 'text/plain'
};

// Which in-app viewer suits this file, if any: 'pdf', 'image', 'text',
// 'word', 'sheet' or null.
function viewerKind(att) {
  const office = officeKind(att.name);
  if (office) return office;
  const ext = (att.name.split('.').pop() || '').toLowerCase();
  const type = (att.type || EXT_TYPES[ext] || '').toLowerCase();
  if (type === 'application/pdf') return 'pdf';
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('text/') && type !== 'text/html' || EXT_TYPES[ext] === 'text/plain') return 'text';
  return null;
}

function attachmentBytes(att) {
  return dataURLToBlob(att.data);
}

function attachmentButtons(att, stop = () => {}) {
  const kind = viewerKind(att);
  return [
    kind ? h('button', { type: 'button', class: 'small', onclick: e => { stop(e); viewAttachment(att); } }, 'View') : '',
    h('button', { type: 'button', class: 'small', title: 'Save the original file to a folder you choose', onclick: e => { stop(e); saveAttachmentCopy(att); } }, 'Save copy…')
  ];
}

function attachmentView(att) {
  const stop = e => e.stopPropagation();
  return h('span', { class: 'attach' }, h('span', { class: 'chip' }, `${att.name} (${fmtSize(att.size)})`), attachmentButtons(att, stop));
}

let viewerUrl = null;
function clearViewer() {
  $('#viewerBody').replaceChildren();
  if (viewerUrl) { URL.revokeObjectURL(viewerUrl); viewerUrl = null; }
}

function viewAttachment(att) {
  const kind = viewerKind(att);
  if (!kind) return saveAttachmentCopy(att);
  const dlg = $('#viewer');
  const body = $('#viewerBody');
  const tabs = $('#viewerTabs');
  clearViewer();
  tabs.replaceChildren();
  tabs.hidden = true;
  $('#viewerTitle').textContent = att.name;
  const blob = attachmentBytes(att);
  const failed = err => body.replaceChildren(h('div', { class: 'viewer-msg' },
    h('p', {}, `Charter couldn't preview this file (${err.message || err}).`),
    h('p', {}, 'It may be password-protected, damaged, or an older format. Use Save copy… to open it in Word or Excel.')));

  if (kind === 'text') {
    const pre = h('pre', { class: 'viewer-text' });
    blob.text().then(t => { pre.textContent = t; });
    body.replaceChildren(pre);
  } else if (kind === 'word' || kind === 'sheet') {
    const { frame, ready } = makeFrame(att.name);
    const loading = h('div', { class: 'viewer-msg' }, 'Preparing preview…');
    body.replaceChildren(loading, frame);
    frame.hidden = true;
    ready.then(async doc => {
      if (kind === 'word') {
        await renderWord(blob, doc);
      } else {
        const sheets = await readSheets(blob);
        const pick = i => {
          showSheet(doc, sheets[i]);
          [...tabs.children].forEach((b, j) => b.classList.toggle('active', i === j));
        };
        if (sheets.length > 1) {
          tabs.replaceChildren(...sheets.map((s, i) => h('button', { type: 'button', onclick: () => pick(i) }, s.name)));
          tabs.hidden = false;
        }
        pick(0);
      }
      loading.remove();
      frame.hidden = false;
    }).catch(failed);
  } else {
    // The blob's type is set here from the viewer kind, never from the file, so
    // a disguised file can't be run as a web page.
    viewerUrl = URL.createObjectURL(new Blob([blob], { type: kind === 'pdf' ? 'application/pdf' : blob.type || 'image/png' }));
    body.replaceChildren(kind === 'pdf'
      ? h('iframe', { class: 'viewer-frame', src: viewerUrl, title: att.name })
      : h('img', { class: 'viewer-img', src: viewerUrl, alt: att.name }));
  }
  $('#viewerSave').onclick = () => saveAttachmentCopy(att);
  $('#viewerClose').onclick = () => dlg.close();
  // The close event arrives a moment later; ignore it if the viewer has
  // already been reopened with another file.
  dlg.onclose = () => { if (!dlg.open) clearViewer(); };
  if (!dlg.open) dlg.showModal();
}

async function saveAttachmentCopy(att) {
  const blob = attachmentBytes(att);
  if (typeof window.showSaveFilePicker === 'function') {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: att.name, id: 'charter-attachments' });
      const w = await handle.createWritable();
      await w.write(blob);
      await w.close();
      toast(`Saved ${handle.name}`);
    } catch (err) {
      if (err.name !== 'AbortError') toast('Could not save: ' + err.message, 6000);
    }
    return;
  }
  // Fallback (Firefox/Safari): a normal download with the real file name. The
  // link is kept alive for 2 minutes so large downloads aren't cut off part-way.
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: att.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}

const MAX_ATTACH = 25 * 1048576, WARN_ATTACH = 5 * 1048576;

function editItem(p, key, item) {
  const def = COLLECTIONS[key];
  const isNew = !item;
  const values = item ? { ...item } : Object.fromEntries(def.fields.map(f => [f.key, f.default ? f.default() : (f.type === 'checkbox' ? false : '')]));
  let attachment = values.attachment || null;

  const controls = def.fields.map(f => {
    const id = 'm_' + f.key;
    let input;
    if (f.type === 'select') input = h('select', { id, name: f.key, value: values[f.key] ?? '' }, h('option', { value: '' }, '—'), f.options.map(o => h('option', { value: o }, o)));
    else if (f.type === 'textarea') input = h('textarea', { id, name: f.key, value: values[f.key] ?? '', required: f.required });
    else if (f.type === 'checkbox') input = h('input', { id, name: f.key, type: 'checkbox', checked: !!values[f.key] });
    else if (f.type === 'file') {
      const current = h('div', { class: 'attach' });
      const showCurrent = () => current.replaceChildren(attachment
        ? [h('span', { class: 'chip' }, `${attachment.name} (${fmtSize(attachment.size)})`),
           attachmentButtons(attachment),
           h('button', { type: 'button', class: 'small danger', onclick: () => { attachment = null; showCurrent(); } }, 'Remove')]
        : h('span', { class: 'muted' }, 'No file attached'));
      showCurrent();
      const picker = h('input', { id, type: 'file' });
      picker.addEventListener('change', async () => {
        const file = picker.files[0];
        if (!file) return;
        if (file.size > MAX_ATTACH) { alert('That file is over 25 MB. Store it in OneDrive/SharePoint and paste its link instead.'); picker.value = ''; return; }
        if (file.size > WARN_ATTACH && !confirm(`${file.name} is ${fmtSize(file.size)}. Attaching large files makes the project file bigger and slower to sync. Attach it anyway?`)) { picker.value = ''; return; }
        attachment = { name: file.name, type: file.type, size: file.size, added: todayISO(), data: await readAsDataURL(file) };
        showCurrent();
      });
      return h('div', { class: 'span-all' }, h('label', { for: id }, f.label), current, picker,
        h('p', { class: 'hint' }, 'A copy is stored inside the project file. Best for small files; for large ones, use a link.'));
    } else input = h('input', { id, name: f.key, type: f.type === 'link' ? 'text' : f.type, value: values[f.key] ?? '', required: f.required, min: f.min, max: f.max, step: f.type === 'number' ? 'any' : null });
    if (f.type === 'checkbox') return h('div', {}, h('label', { for: id }, input, ' ', f.label));
    return h('div', { class: f.wide || f.type === 'textarea' ? 'span-all' : '' },
      h('label', { for: id }, f.label + (f.required ? ' *' : '')), f.type === 'textarea' ? withDictation(input) : input, f.hint ? h('p', { class: 'hint' }, f.hint) : '');
  });

  openModal({
    title: `${isNew ? 'Add' : 'Edit'} ${def.singular}`,
    body: h('div', { class: 'grid cols-2' }, controls),
    onDelete: isNew ? null : () => {
      if (!confirm(`Delete this ${def.singular}?`)) return false;
      change(p, () => { p[key] = p[key].filter(x => x !== item); });
      render();
    },
    onSave: form => {
      const out = isNew ? { id: uid() } : item;
      change(p, () => {
        for (const f of def.fields) {
          if (f.type === 'file') out.attachment = attachment;
          else if (f.type === 'checkbox') out[f.key] = form.elements[f.key].checked;
          else out[f.key] = form.elements[f.key].value;
        }
        if (isNew) p[key].push(out);
      });
      render();
    }
  });
}

function openModal({ title, body, onSave, onDelete }) {
  const dlg = $('#modal');
  const form = $('#modalForm');
  $('#modalTitle').textContent = title;
  $('#modalBody').replaceChildren(body);
  const del = $('#modalDelete');
  del.hidden = !onDelete;
  del.onclick = () => { if (onDelete() !== false) dlg.close(); };
  $('#modalCancel').onclick = () => dlg.close();
  form.onsubmit = e => { e.preventDefault(); onSave(form); dlg.close(); };
  dlg.onclose = stopDictation;
  dlg.showModal();
  const first = body.querySelector('input, select, textarea');
  if (first) first.focus();
}

// ---------------------------------------------------------------------------
// Highlight report (printable; "Save as PDF" from the print dialog)
// ---------------------------------------------------------------------------

function renderReport(p) {
  const last = latest(p.updates, 'date');
  const s = savingsTotals(p);
  const openRisks = sortItems('risks', p.risks.filter(r => r.status !== 'Closed')).slice(0, 8);
  const openIssues = p.issues.filter(i => i.status !== 'Closed');
  const coming = upcomingItems(p).filter(i => daysUntil(i.date) <= 60);
  const tbl = (heads, rows) => rows.length
    ? h('table', {}, h('thead', {}, h('tr', {}, heads.map(x => h('th', {}, x)))), h('tbody', {}, rows.map(r => h('tr', {}, r.map(c => h('td', { class: 'pre' }, c ?? ''))))))
    : h('p', { class: 'empty' }, 'None');

  main.replaceChildren(
    h('div', { class: 'no-print', style: 'margin-bottom:1rem' },
      h('button', { type: 'button', onclick: () => go(`#/project/${p.id}`) }, '← Back to project'), ' ',
      h('button', { type: 'button', class: 'primary', onclick: () => window.print() }, 'Print / save as PDF')),
    h('div', { class: 'card report' },
      h('h1', {}, `Highlight report: ${p.name}`),
      h('p', { class: 'muted' }, `${p.reference ? p.reference + ' · ' : ''}Prepared ${fmtDate(todayISO())}${p.lead ? ' · Lead: ' + p.lead : ''}`),
      h('section', {}, tbl(['Status', 'RAG', 'Priority', 'Stage', 'Days open', 'Planned end', 'Deadline'],
        [[p.status, p.rag, p.priority, p.currentStage || p.process, String(daysOpen(p) ?? ''), fmtDate(p.dates.plannedEnd), fmtDate(p.dates.deadline)]])),
      h('section', {}, h('h2', {}, 'Summary'), h('p', { class: 'pre' }, p.description || '—')),
      h('section', {}, h('h2', {}, 'Latest progress'),
        last ? [h('p', {}, h('strong', {}, `${fmtDate(last.date)} (${last.rag}): `), last.summary),
          last.done ? h('p', { class: 'pre' }, h('strong', {}, 'Work completed: '), last.done) : '',
          last.next ? h('p', { class: 'pre' }, h('strong', {}, 'Planned next: '), last.next) : ''] : h('p', { class: 'empty' }, 'No updates recorded.')),
      h('section', {}, h('h2', {}, 'Coming up (next 60 days) and overdue'), tbl(['Date', 'Item', 'Type'], coming.map(i => [fmtDate(i.date), i.label, i.kind]))),
      h('section', {}, h('h2', {}, 'Key risks'), tbl(['Risk', 'Score', 'Response', 'Owner'], openRisks.map(r => [r.title, String(riskScore(r) || ''), r.response, r.owner]))),
      h('section', {}, h('h2', {}, 'Open issues'), tbl(['Issue', 'Type', 'Priority', 'Owner', 'Status'], openIssues.map(i => [i.title, i.type, i.priority, i.owner, i.status]))),
      h('section', {}, h('h2', {}, 'Benefits'), tbl(['', 'Expected / yr', 'Realised / yr'],
        [['Hours saved', fmtNum(s.hoursExpected) || '0', fmtNum(s.hoursRealised) || '0'], ['Cost saved', fmtMoney(s.costExpected) || '£0', fmtMoney(s.costRealised) || '£0']])),
      h('section', {}, h('h2', {}, 'Budget and tolerances'), tbl(['Expected cost', 'Actual to date', ...TOLERANCE_AREAS.map(a => `${a[0].toUpperCase()}${a.slice(1)} tolerance`)],
        [[fmtMoney(p.businessCase.expectedCost), fmtMoney(p.businessCase.actualCost), ...TOLERANCE_AREAS.map(a => p.tolerances[a])]]))));
}

// ---------------------------------------------------------------------------
// Start-up
// ---------------------------------------------------------------------------

// Bottom-left corner: which version of Charter this is.
function renderVersion(updateReady = false) {
  const el = $('#appVersion');
  const v = self.CHARTER_VERSION || '?';
  const released = self.CHARTER_RELEASED ? ` · ${fmtDate(self.CHARTER_RELEASED)}` : '';
  el.replaceChildren(h('span', { title: `Charter version ${v}, released ${fmtDate(self.CHARTER_RELEASED) || 'unknown'}` }, `Charter v${v}${released}`));
  if (updateReady) {
    el.classList.add('update');
    el.append(' · New version ready ', h('button', { type: 'button', class: 'small', onclick: () => location.reload() }, 'Reload'));
  }
}

async function init() {
  renderVersion();
  initStartup({
    h, bound, change, render, go, openModal, badge, fmtDate, fmtMoney, fmtNum, truncate, toast, todayISO, state, newProject,
    afterNewProject: nudgeToSave
  });
  initInitiation({
    h, bound, change, render, go, openModal, badge, fmtDate, fmtMoney, fmtNum, truncate, toast, todayISO, state,
    collectionCard, gantt, downloadText
  });
  initInstallPrompt();
  initDictationShortcut(msg => toast(msg, 4500));
  $('#btnNewFile').addEventListener('click', newFile);
  $('#btnOpenFile').addEventListener('click', openFile);
  $('#btnSave').addEventListener('click', () => saveToFile());
  $('#btnSaveAs').addEventListener('click', saveAs);
  $('#btnNewProject').addEventListener('click', addProject);
  $('#projectSearch').addEventListener('input', renderSidebar);
  document.querySelector('[data-nav="dashboard"]').addEventListener('click', () => go('#/'));
  window.addEventListener('hashchange', render);
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveToFile(); }
  });
  window.addEventListener('beforeunload', e => {
    if (state.dirty && !(state.handle && state.permission && state.autosave)) { e.preventDefault(); e.returnValue = ''; }
  });
  // When you come back to the tab, pick up changes synced from elsewhere.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.handle && state.permission) syncFromFile();
  });

  try {
    const [ws, meta, handle] = await Promise.all([kvGet('workspace'), kvGet('meta'), kvGet('handle')]);
    if (ws) state.ws = normaliseWorkspace(ws);
    if (meta) Object.assign(state, { dirty: !!meta.dirty, fileName: meta.fileName || '', lastModified: meta.lastModified || 0, autosave: meta.autosave !== false, lastSavedAt: meta.lastSavedAt ? new Date(meta.lastSavedAt) : null });
    if (handle && supportsDirectSave) {
      state.handle = handle;
      state.fileName = handle.name;
      state.permission = await hasPermission(handle, false);
      if (state.permission) await syncFromFile(); else showReconnectBanner();
    }
  } catch (err) {
    console.error(err);
    toast('Could not load saved data from this browser: ' + err.message, 8000);
  }
  render();

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    // updateViaCache 'none': always check GitHub for a new version, never the HTTP cache.
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(err => console.warn('Offline cache not available:', err));
    // A new version has installed in the background: offer a reload to switch to it.
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) renderVersion(true); });
  }
}

init();
