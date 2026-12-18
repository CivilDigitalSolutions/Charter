// The Initiating a Project (IP) views: the fact-finding tracker for the
// initiation stage tasks, the four management approaches, the full business
// case and project plan, the compiled PID, and the Gate 2 decision.
//
// Rules live in initiation.js. Shared pieces (lists, confidence controls,
// suggestions, gate panel) come from startup.js; the project's own registers
// (benefits, risks, stakeholders, stages, milestones) are drawn by app.js's
// collectionCard, passed in with initInitiation().

import { withDictation } from './dictation.js';
import { PHASES, TASK_SOURCES, TASK_STATUSES, phaseOf, canMove, movePhase, tasksOf, openTasks, stepDoneIn, submitGate, withdrawGate, openGate, lastDecision } from './lifecycle.js';
import {
  IP_PHASES, IP_WORK, BC_FIELDS, REVIEW_CADENCE, REPORT_FREQUENCY, CORE_TOLERANCES, APPLY_TARGETS,
  startInitiation, importObcRisks, pidChecklist, pidProgress, guessItems, applyFindings, defaultTarget, getPath,
  pidSections, pidMarkdown, pidJSON, ipStarted, canResume
} from './initiation.js';
import {
  lifecycleBadge, progressBar, peopleDatalist, withList, card, confidenceControls, suggestionsCard,
  listEditor, checklistCard, gatePanel, gateHistory, shelve
} from './startup.js';

let ctx;
// ctx: the startup.js ctx plus { collectionCard, gantt, downloadText }
export function initInitiation(c) { ctx = c; }

const STEPS = [
  ['tasks', 'Initiation tasks'],
  ['business', 'Full business case'],
  ['risk', 'Risk approach'],
  ['quality', 'Quality approach'],
  ['change', 'Change control'],
  ['comms', 'Communication'],
  ['plan', 'Project plan'],
  ['controls', 'Tolerances'],
  ['pid', 'PID'],
  ['gate', 'Readiness & Gate 2']
];

const filled = v => v != null && String(v).trim() !== '';
const statusCls = s => ({ Done: 'green', 'In Progress': 'blue', 'To Do': 'grey' }[s] || 'grey');
const stepHref = (p, step) => step === 'team' ? `#/project/${p.id}/startup/roles` : `#/project/${p.id}/initiation/${step}`;

// ---------------------------------------------------------------------------
// The IP tab
// ---------------------------------------------------------------------------

export function initiationTab(p, sub) {
  const { h } = ctx;
  const ph = phaseOf(p);
  if (!IP_WORK.includes(ph) && ph !== IP_PHASES.AUTHORIZED && !canResume(p)) return lockedCard(p);
  if (ph === PHASES.APPROVED) return startCard(p);

  const list = pidChecklist(p);
  const step = STEPS.some(([k]) => k === sub) ? sub
    : ph === IP_PHASES.AWAITING_PID || ph === IP_PHASES.AUTHORIZED ? 'gate'
    : (STEPS.find(([k]) => stepDoneIn(list, k) === false) || ['pid'])[0];

  const prog = h('span', {});
  const nav = h('div', { class: 'steps', role: 'tablist', 'aria-label': 'Initiation steps' });
  const refresh = () => {
    const now = pidChecklist(p);
    prog.replaceChildren(progressBar(p, pidProgress(p), 'PID'));
    nav.replaceChildren(...STEPS.map(([k, label]) => {
      const done = stepDoneIn(now, k);
      const mark = done === true ? h('span', { class: 'mark done', 'aria-label': 'complete' }, '✓')
        : done === false ? h('span', { class: 'mark', 'aria-label': 'not complete' }, '○') : '';
      return h('button', { type: 'button', role: 'tab', class: k === step ? 'active' : '', 'aria-selected': k === step ? 'true' : 'false',
        onclick: () => ctx.go(`#/project/${p.id}/initiation/${k}`) }, mark, label);
    }));
  };
  refresh();

  const sections = {
    tasks: () => tasksSection(p),
    business: () => businessSection(p, refresh),
    risk: () => riskSection(p, refresh),
    quality: () => qualitySection(p, refresh),
    change: () => changeSection(p, refresh),
    comms: () => commsSection(p, refresh),
    plan: () => planSection(p, refresh),
    controls: () => controlsSection(p, refresh),
    pid: () => h('div', { class: 'card' },
      h('div', { class: 'card-head no-print' }, h('h2', {}, 'Project Initiation Documentation (PID)'), exportButtons(p)),
      h('p', { class: 'hint no-print' }, 'Compiled automatically from the mandate, start-up products and the initiation steps. Edit those to change it.'),
      pidDoc(p, { embedded: true })),
    gate: () => gateSection(p)
  };

  return h('div', {},
    h('div', { class: 'card su-head' },
      h('div', { class: 'card-head' },
        h('div', { class: 'su-title' }, h('h2', {}, 'Initiating a project (IP)'), lifecycleBadge(p), prog),
        h('div', { class: 'su-actions no-print' }, actions(p))),
      message(p)),
    nav,
    sections[step]());
}

function lockedCard(p) {
  const { h } = ctx;
  const ph = phaseOf(p);
  return h('div', { class: 'card welcome' },
    h('h2', {}, 'Initiating a project (IP)'),
    h('p', {}, ph
      ? `Initiation unlocks when the project board approves the start-up (SU) gate. This project is at "${ph}".`
      : 'This project isn\'t in the PRINCE2 lifecycle. Start it on the Start-up (SU) tab.'),
    h('button', { type: 'button', class: 'primary', onclick: () => ctx.go(`#/project/${p.id}/startup`) }, 'Go to Start-up (SU)'));
}

// Approved (Initiation): show what carries over, then start.
function startCard(p) {
  const { h } = ctx;
  const { su } = p.lifecycle;
  const tasks = tasksOf(p);
  const guesses = BC_FIELDS.filter(f => su.obcMeta[f.obc].confidence === 'Guess' || !filled(su.obc[f.obc]));
  const d = lastDecision(p, 'SU');
  const start = () => { ctx.change(p, () => startInitiation(p)); ctx.go(`#/project/${p.id}/initiation/tasks`); ctx.toast('Initiation started.'); };
  return h('div', { class: 'card welcome' },
    h('h2', {}, 'Ready to initiate'),
    h('p', {}, `The project board authorised initiation${d && d.date ? ' on ' + ctx.fmtDate(d.date) : ''}. Initiation turns the start-up products into the Project Initiation Documentation (PID), which the board approves at Gate 2 before delivery starts.`),
    h('p', {}, h('strong', {}, 'Carried over from start-up:')),
    h('ul', {},
      h('li', {}, `${tasks.length} initiation stage task${tasks.length === 1 ? '' : 's'}, to track as fact-finding.`),
      h('li', {}, 'The outline business case, as the starting point for the full business case', guesses.length ? ` (${guesses.length} part${guesses.length === 1 ? '' : 's'} still a guess or blank).` : '.'),
      h('li', {}, 'The mandate, approach, team and lessons, straight into the PID.'),
      d && filled(d.notes) ? h('li', {}, `The board's conditions: "${d.notes}"`) : ''),
    h('div', { class: 'su-actions' }, h('button', { type: 'button', class: 'primary', onclick: start }, 'Start initiation'),
      h('button', { type: 'button', class: 'danger', onclick: () => shelve(p) }, 'Shelve')));
}

function submit(p) {
  const { done, total } = pidProgress(p);
  const left = openTasks(p).length;
  const guesses = guessItems(p).length;
  const warn = [done < total ? `${total - done} PID readiness item(s) are incomplete` : '', left ? `${left} initiation task(s) are not done` : '', guesses ? `${guesses} business case item(s) are still marked Guess` : ''].filter(Boolean);
  if (warn.length && !confirm(`${warn.join(', ')}.\n\nSubmit the PID to the project board anyway?`)) return;
  ctx.change(p, () => submitGate(p, 'IP'));
  ctx.go(`#/project/${p.id}/initiation/gate`);
  ctx.toast('PID submitted for Gate 2.');
}

function actions(p) {
  const { h } = ctx;
  const ph = phaseOf(p);
  const btn = (label, fn, cls = '') => h('button', { type: 'button', class: cls, onclick: fn }, label);
  const out = [];
  if (canMove(p, IP_PHASES.AWAITING_PID)) out.push(btn('Submit PID for approval', () => submit(p), 'primary'));
  if (ph === IP_PHASES.AWAITING_PID) {
    out.push(btn('Record decision', () => ctx.go(`#/project/${p.id}/initiation/gate`), 'primary'));
    out.push(btn('Withdraw submission', () => {
      if (!confirm('Withdraw the PID and go back to initiating?')) return;
      ctx.change(p, () => withdrawGate(p, 'IP'));
      ctx.render();
    }));
  }
  if ((ph === IP_PHASES.INITIATING || ph === IP_PHASES.PID_REVISIONS)) out.push(btn('Shelve', () => shelve(p), 'danger'));
  if (canResume(p)) out.push(btn('Resume initiation', () => { ctx.change(p, () => movePhase(p, IP_PHASES.INITIATING, 'Initiation resumed')); ctx.render(); }, 'primary'));
  if (ph === IP_PHASES.AUTHORIZED) out.push(btn('Go to project overview', () => ctx.go(`#/project/${p.id}/overview`)));
  return out;
}

function message(p) {
  const { h, fmtDate } = ctx;
  const ph = phaseOf(p);
  const d = lastDecision(p, 'IP');
  const left = openTasks(p).length;
  const msg = {
    [IP_PHASES.INITIATING]: `Work through the initiation tasks and record what you find, then complete each PID section. ${left ? `${left} task${left === 1 ? '' : 's'} still open.` : 'All tasks are done.'}`,
    [IP_PHASES.PID_REVISIONS]: `The project board asked for PID revisions${d && d.date ? ' on ' + fmtDate(d.date) : ''}${d && d.notes ? `: "${d.notes}"` : '.'} They are suggested as tasks under Initiation tasks. Submit again when ready.`,
    [IP_PHASES.AWAITING_PID]: `PID submitted to the project board on ${fmtDate((openGate(p, 'IP') || {}).submitted)}. Record its decision under Readiness & Gate 2.`,
    [IP_PHASES.AUTHORIZED]: `The project board authorised the project for delivery${d && d.date ? ' on ' + fmtDate(d.date) : ''}${d && d.approver ? ' (' + d.approver + ')' : ''}. The PID is the baseline; manage delivery from the other tabs.`,
    [PHASES.SHELVED]: 'Shelved during initiation. Resume initiation to pick it up where it stopped.'
  }[ph];
  return msg ? h('p', { class: 'hint', style: 'margin:0' }, msg) : '';
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

function tasksSection(p) {
  const { h } = ctx;
  const tasks = tasksOf(p);
  const count = s => tasks.filter(t => t.status === s).length;
  const editor = listEditor(p, () => p.lifecycle.su.initiationPlan, {
    title: 'Initiation stage tasks', singular: 'task', sort: 'target',
    help: 'The fact-finding behind the PID. Carried over from the start-up initiation stage plan. Record what each task finds, then apply it to the PID.',
    fields: [
      { key: 'task', label: 'Task', type: 'text', required: true, list: true, wide: true },
      { key: 'source', label: 'Source', type: 'select', options: TASK_SOURCES, list: true },
      { key: 'owner', label: 'Owner', type: 'text', list: true, datalist: 'peopleList' },
      { key: 'target', label: 'Target date', type: 'date', list: true },
      { key: 'status', label: 'Status', type: 'select', options: TASK_STATUSES, list: true, badge: statusCls },
      { key: 'findings', label: 'Findings / evidence', type: 'textarea', list: true, hint: 'What you found, with a link to the evidence.' },
      { key: 'effort', label: 'Effort (days)', type: 'number' },
      { key: 'cost', label: 'Cost (£)', type: 'number', money: true }
    ],
    afterSave: t => { t.status ||= 'To Do'; t.done = t.status === 'Done'; },
    rowActions: t => [
      h('button', { type: 'button', class: 'small', disabled: !filled(t.findings), title: filled(t.findings) ? 'Write these findings into the PID' : 'Record findings first',
        onclick: () => applyDialog(p, t) }, 'Apply findings to PID'),
      t.appliedTo ? h('div', { class: 'hint' }, `Applied to ${t.appliedTo}`) : ''
    ]
  });
  return h('div', {},
    h('div', { class: 'stats' },
      ['To Do', 'In Progress', 'Done'].map(s => h('div', { class: 'stat' }, h('div', { class: 'v' }, count(s)), h('div', { class: 'l' }, s)))),
    suggestionsCard(p), editor, peopleDatalist('peopleList'));
}

function applyDialog(p, t) {
  const { h } = ctx;
  const target = h('select', { id: 'af_target', required: true }, h('option', { value: '' }, '— choose where it goes —'),
    APPLY_TARGETS.map(x => h('option', { value: x.key }, x.label)));
  target.value = defaultTarget(t);
  const text = h('textarea', { id: 'af_text', rows: 6 });
  const oneOff = h('input', { id: 'af_oneoff', type: 'number', step: 'any', min: 0 });
  const running = h('input', { id: 'af_running', type: 'number', step: 'any', min: 0 });
  const verify = h('input', { id: 'af_verify', type: 'checkbox', checked: true });
  const markDone = h('input', { id: 'af_done', type: 'checkbox', checked: t.status !== 'Done' });
  const costRow = h('div', { class: 'grid cols-2' },
    h('div', {}, h('label', { for: 'af_oneoff' }, 'One-off cost (£)'), oneOff),
    h('div', {}, h('label', { for: 'af_running' }, 'Running cost (£ per year)'), running));
  const verifyRow = h('label', { for: 'af_verify', class: 'check' }, verify, ' Mark this part of the business case as Verified');
  const fill = () => {
    const tgt = APPLY_TARGETS.find(x => x.key === target.value);
    const current = tgt && tgt.path ? (getPath(p, tgt.path) || '') : '';
    text.value = tgt && tgt.newRisk ? t.findings : current.includes(t.findings) ? current : [current, t.findings].filter(filled).join('\n\n');
    costRow.hidden = !(tgt && tgt.costs);
    verifyRow.hidden = !(tgt && tgt.conf);
    oneOff.value = p.businessCase.expectedCost || '';
    running.value = p.businessCase.runningCost || '';
  };
  target.addEventListener('change', fill);
  fill();
  ctx.openModal({
    title: 'Apply findings to the PID',
    body: h('div', { class: 'grid' },
      h('div', {}, h('strong', {}, t.task), h('p', { class: 'pre hint' }, t.findings)),
      h('div', {}, h('label', { for: 'af_target' }, 'Where in the PID'), target),
      h('div', {}, h('label', { for: 'af_text' }, 'New text (edit before saving)'), withDictation(text)),
      costRow, verifyRow,
      h('label', { for: 'af_done', class: 'check' }, markDone, ' Mark the task done')),
    onSave: () => {
      ctx.change(p, () => applyFindings(p, t, { target: target.value, text: text.value, verify: verify.checked, oneOff: oneOff.value, running: running.value, markDone: markDone.checked }));
      ctx.render();
      ctx.toast(`Applied to ${t.appliedTo}.`);
    }
  });
}

function businessSection(p, refresh) {
  const { h, bound, fmtMoney } = ctx;
  const { su, ip } = p.lifecycle;
  const outline = f => {
    const v = su.obc[f.obc];
    const m = su.obcMeta[f.obc];
    return filled(v) ? `Outline: ${v.length > 160 ? v.slice(0, 159) + '…' : v}${m.confidence ? ` (${m.confidence})` : ''}` : 'Outline: blank.';
  };
  return h('div', {},
    card('Full business case', 'Developed from the outline business case. Refine each guess into a verified figure, and set its confidence to Verified once it is backed by evidence. This is the same business case as on the Business case tab.',
      h('div', { class: 'grid cols-2' },
        bound(p, 'businessCase.expectedCost', { type: 'number', label: 'One-off cost (£)', onAfter: refresh }),
        bound(p, 'businessCase.runningCost', { type: 'number', label: 'Running costs (£ per year)', onAfter: refresh })),
      h('div', { class: 'grid', style: 'margin-top:.9rem' }, BC_FIELDS.map(f => h('div', { class: 'conf-field' },
        bound(p, `businessCase.${f.key}`, { type: f.type, label: f.label, hint: outline(f), onAfter: refresh }),
        confidenceControls(p, `lifecycle.ip.bcMeta.${f.key}`, refresh)))),
      h('div', { class: 'grid', style: 'margin-top:.9rem' },
        bound(p, 'businessCase.options', { type: 'textarea', label: 'Options considered (including "do nothing")' }),
        bound(p, 'businessCase.investmentAppraisal', { type: 'textarea', label: 'Investment appraisal / value for money' })),
      filled(p.businessCase.expectedCost) || filled(p.businessCase.runningCost)
        ? h('p', { class: 'hint' }, `Cost over 3 years: ${fmtMoney((+p.businessCase.expectedCost || 0) + 3 * (+p.businessCase.runningCost || 0)) || '£0'} (one-off plus 3 years of running costs).`) : ''),
    h('p', { class: 'hint' }, 'Measurable benefits, with a target and an owner each:'),
    ctx.collectionCard(p, 'benefits'));
}

function riskSection(p, refresh) {
  const { h, bound } = ctx;
  const r = 'lifecycle.ip.approaches.risk';
  const obcRisks = p.lifecycle.su.obc.risks;
  const importBtn = filled(obcRisks) && !p.lifecycle.ip.risksImported
    ? h('div', { class: 'card suggest' },
      h('p', { style: 'margin:0 0 .5rem' }, 'The outline business case lists major risks. Add each line to the risk register?'),
      h('p', { class: 'pre hint' }, obcRisks),
      h('button', { type: 'button', class: 'primary small', onclick: () => { let n = 0; ctx.change(p, () => { n = importObcRisks(p); }); ctx.render(); ctx.toast(`Added ${n} risk(s). Score them below.`); } }, 'Add to risk register'),
      ' ', h('button', { type: 'button', class: 'small', onclick: () => { ctx.change(p, () => { p.lifecycle.ip.risksImported = true; }); ctx.render(); } }, 'No thanks'))
    : '';
  return h('div', {},
    card('Risk management approach', 'How risks will be identified, assessed and controlled, and how much risk the board will accept.',
      h('div', { class: 'grid cols-2' },
        bound(p, `${r}.appetite`, { type: 'textarea', label: 'Risk appetite / tolerance', cls: 'span-all', placeholder: 'e.g. Low appetite for data-protection risk; any risk scoring 15+ goes to the board', onAfter: refresh }),
        bound(p, `${r}.cadence`, { type: 'select', options: ['', ...REVIEW_CADENCE], label: 'Risk review cadence', onAfter: refresh }),
        h('div', {}),
        bound(p, `${r}.procedure`, { type: 'textarea', label: 'Procedure (identify, assess, plan, implement, communicate)', cls: 'span-all' }))),
    importBtn,
    ctx.collectionCard(p, 'risks'));
}

function qualitySection(p, refresh) {
  const { h, bound } = ctx;
  const q = 'lifecycle.ip.approaches.quality';
  return h('div', {},
    card('Quality management approach', 'What "good" looks like for the customer, and who confirms each deliverable meets it.',
      h('div', { class: 'grid cols-2' },
        bound(p, `${q}.expectations`, { type: 'textarea', label: 'Customer quality expectations', cls: 'span-all', onAfter: refresh }),
        withList(bound(p, `${q}.signoff`, { label: 'Who signs off deliverables', onAfter: refresh }), 'peopleList')),
      peopleDatalist('peopleList')),
    listEditor(p, () => p.lifecycle.ip.approaches.quality.criteria, {
      title: 'Acceptance criteria', singular: 'criterion',
      help: 'The measurable conditions the project\'s output must meet before it is accepted. Tick each one off as it is met. Individual quality checks go on the Quality tab.',
      fields: [
        { key: 'criterion', label: 'Criterion', type: 'text', required: true, list: true, wide: true },
        { key: 'measure', label: 'How it is measured', type: 'text', list: true },
        { key: 'met', label: 'Met', type: 'checkbox', list: true }
      ]
    }));
}

function changeSection(p, refresh) {
  const { h, bound } = ctx;
  const c = 'lifecycle.ip.approaches.change';
  return h('div', {},
    card('Change control approach', 'How requests to change scope, cost or time are raised, logged, assessed and approved. Changes themselves are logged in the Issues register.',
      h('div', { class: 'grid cols-2' },
        bound(p, `${c}.procedure`, { type: 'textarea', label: 'How changes are requested and logged', cls: 'span-all', placeholder: 'e.g. Raise a request for change in the issue register; PM assesses impact within 5 days', onAfter: refresh }),
        withList(bound(p, `${c}.authority`, { label: 'Who can approve changes (change authority)', placeholder: 'e.g. PM up to £2k / 1 week; board above', onAfter: refresh }), 'peopleList'),
        bound(p, `${c}.budget`, { label: 'Change budget', placeholder: 'e.g. £5,000 held by the Executive' })),
      peopleDatalist('peopleList')));
}

function commsSection(p, refresh) {
  const { h, bound } = ctx;
  const c = 'lifecycle.ip.approaches.comms';
  return h('div', {},
    card('Communication management approach', 'Who needs to hear what, how often, and how.',
      h('div', { class: 'grid cols-2' },
        bound(p, `${c}.frequency`, { type: 'select', options: ['', ...REPORT_FREQUENCY], label: 'Highlight report frequency', onAfter: refresh }),
        bound(p, `${c}.channels`, { label: 'Channels', placeholder: 'e.g. Teams channel, monthly board meeting, email' }),
        bound(p, `${c}.notes`, { type: 'textarea', label: 'Notes', cls: 'span-all' }))),
    ctx.collectionCard(p, 'stakeholders'));
}

function planSection(p, refresh) {
  const { h, bound } = ctx;
  const pl = 'lifecycle.ip.plan';
  return h('div', {},
    card('Project plan', 'The delivery stages and milestones the board is asked to approve. These are the same stages and milestones as on Plans & timeline.',
      h('div', { class: 'grid' },
        bound(p, `${pl}.summary`, { type: 'textarea', label: 'Plan summary' }),
        bound(p, `${pl}.dependencies`, { type: 'textarea', label: 'Dependencies', placeholder: 'Other projects, suppliers or decisions this plan relies on' }))),
    h('div', { class: 'card' }, h('h2', {}, 'Timeline'), ctx.gantt(p)),
    ctx.collectionCard(p, 'stages'),
    ctx.collectionCard(p, 'deadlines'));
}

function controlsSection(p, refresh) {
  const { h, bound } = ctx;
  const ph = { time: 'e.g. ± 2 weeks', cost: 'e.g. ± 10%', scope: 'e.g. must-haves only', quality: 'e.g. zero critical defects', risk: 'e.g. no risk scoring ≥ 20', benefits: 'e.g. no less than 90%' };
  const field = k => bound(p, `tolerances.${k}`, { label: k[0].toUpperCase() + k.slice(1) + (CORE_TOLERANCES.includes(k) ? ' *' : ''), placeholder: ph[k], onAfter: refresh });
  return card('Project controls: tolerances', 'How far the project can stray from plan before the Project Manager must escalate to the board (manage by exception). Time, cost, scope and quality are needed for the PID. These are the same tolerances as on the Business case tab.',
    h('div', { class: 'grid cols-3' }, ['time', 'cost', 'scope', 'quality', 'risk', 'benefits'].map(field)));
}

function gateSection(p) {
  const { h } = ctx;
  const ph = phaseOf(p);
  const items = pidChecklist(p);
  const left = openTasks(p);
  const flags = left.length ? card('Still open', 'Initiation tasks that are not done yet:',
    h('ul', {}, left.map(t => h('li', {}, t.task, ' ', ctx.badge(t.status, statusCls(t.status)))))) : '';
  return h('div', {},
    ph === IP_PHASES.AWAITING_PID ? gatePanel(p, 'IP', {
      title: 'Project board Gate 2: authorise the project',
      help: 'Directing a Project: the board reviews the PID and decides whether to authorise delivery. Authorising moves the project into its first delivery stage, with the PID as its baseline.',
      approved: 'Authorized: the project is now in delivery.'
    }) : '',
    checklistCard('PID readiness', items, step => stepHref(p, step),
      canMove(p, IP_PHASES.AWAITING_PID) ? h('div', { class: 'no-print', style: 'margin-top:.75rem' },
        h('button', { type: 'button', class: 'primary', onclick: () => submit(p) }, 'Submit PID for approval')) : ''),
    flags,
    gateHistory(p, 'IP'));
}

// ---------------------------------------------------------------------------
// The PID: on screen, printable, Markdown and JSON
// ---------------------------------------------------------------------------

const fileBase = p => (p.name || 'project').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') + '-PID';

function exportButtons(p, { printable = true } = {}) {
  const { h } = ctx;
  return h('div', { class: 'su-actions' },
    printable ? h('button', { type: 'button', class: 'primary small', onclick: () => ctx.go(`#/pid/${p.id}`) }, 'Printable view') : '',
    h('button', { type: 'button', class: 'small', onclick: () => ctx.downloadText(fileBase(p) + '.md', pidMarkdown(p), 'text/markdown') }, 'Export Markdown'),
    h('button', { type: 'button', class: 'small', onclick: () => ctx.downloadText(fileBase(p) + '.json', pidJSON(p)) }, 'Export JSON'));
}

export function pidDoc(p, { embedded = false } = {}) {
  const { h } = ctx;
  const none = h('span', { class: 'muted' }, 'Not yet provided');
  const { done, total } = pidProgress(p);
  const confCls = c => ({ Verified: 'green', Estimate: 'blue', Guess: 'amber' }[c] || 'grey');
  const H = embedded ? 'h3' : 'h2';
  const item = it => {
    if (it.heading) return h('h4', {}, it.heading);
    if (it.kv) return h('table', { class: 'kv' }, h('tbody', {}, it.kv.map(([k, v, c]) =>
      h('tr', {}, h('th', {}, k), h('td', { class: 'pre' }, filled(v) ? v : none, c && filled(v) ? [' ', ctx.badge(c, confCls(c))] : '')))));
    const { heads, rows, empty } = it.table;
    return rows.length
      ? h('table', {}, h('thead', {}, h('tr', {}, heads.map(x => h('th', {}, x)))), h('tbody', {}, rows.map(r => h('tr', {}, r.map(c => h('td', { class: 'pre' }, c ?? ''))))))
      : h('p', { class: 'empty' }, empty);
  };
  return h('div', { class: 'report brief' },
    embedded ? '' : h('h1', {}, `Project Initiation Documentation: ${p.name}`),
    h('p', { class: 'muted' }, [p.reference, `Status: ${phaseOf(p) || p.status}`, `PID readiness ${done}/${total}`, `Prepared ${ctx.fmtDate(ctx.todayISO())}`].filter(Boolean).join(' · ')),
    pidSections(p).map(s => h('section', {}, h(H, {}, s.title), s.items.map(item))));
}

export function renderPidPage(main, p) {
  const { h } = ctx;
  main.replaceChildren(
    h('div', { class: 'no-print', style: 'margin-bottom:1rem' },
      h('button', { type: 'button', onclick: () => ctx.go(`#/project/${p.id}/initiation/pid`) }, '← Back to initiation'), ' ',
      h('button', { type: 'button', class: 'primary', onclick: () => window.print() }, 'Print / save as PDF'), ' ',
      exportButtons(p, { printable: false })),
    h('div', { class: 'card' }, pidDoc(p)));
}
