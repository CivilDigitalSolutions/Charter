// The Starting up a Project (SU) views: quick mandate capture, the guided SU
// workspace, the compiled Project Brief, and the readiness checklist and
// project board gate decision.
//
// The rules live in lifecycle.js; this file only draws them. app.js passes in
// its shared helpers once with initStartup(), so this module doesn't depend on
// app.js directly.

import { withDictation } from './dictation.js';
import {
  PHASES, PHASE_INFO, SU_PHASES, STRATEGIC_ALIGNMENT, APPROACHES, BOARD_ROLES, OBC_FIELDS, CONFIDENCE, TASK_SOURCES,
  phaseOf, stageOf, canMove, movePhase, suChecklist, suProgress, stepDone, openGate, openTasks, gateDef, gatesOf,
  phaseForDecision, lastDecision as lastGateDecision, submitForGate, withdrawSubmission, decideGate,
  suggestedTasks, addSuggestedTask, dismissSuggestion, newId
} from './lifecycle.js';

let ctx;
// ctx: { h, bound, change, render, go, openModal, badge, fmtDate, fmtMoney, fmtNum, truncate, toast, todayISO, state, newProject, afterNewProject }
export function initStartup(c) { ctx = c; }

const STEPS = [
  ['mandate', 'Mandate'],
  ['roles', 'Team & roles'],
  ['lessons', 'Lessons'],
  ['business', 'Outline business case'],
  ['approach', 'Project approach'],
  ['plan', 'Initiation stage plan'],
  ['brief', 'Project brief'],
  ['gate', 'Readiness & gate']
];

const filled = v => v != null && String(v).trim() !== '';
const lastHistory = (p, to) => p.lifecycle.history.filter(e => e.to === to).at(-1);
const lastDecision = p => lastGateDecision(p, 'SU');

// ---------------------------------------------------------------------------
// Small shared pieces (also used by the dashboard and sidebar)
// ---------------------------------------------------------------------------

export function lifecycleBadge(p) {
  const ph = phaseOf(p);
  return ph ? ctx.badge(ph, (PHASE_INFO[ph] || {}).cls) : '';
}

// prog: { done, total, pct } (defaults to SU readiness).
export function progressBar(p, prog = suProgress(p), what = 'start-up') {
  const { h } = ctx;
  const { done, total, pct } = prog;
  const bar = h('span', { class: 'bar' + (done === total ? ' complete' : '') });
  bar.style.width = pct + '%';
  return h('span', { class: 'progress', title: `${done} of ${total} ${what} items complete`, role: 'img', 'aria-label': `${done} of ${total} ${what} items complete` },
    h('span', { class: 'track' }, bar), h('span', { class: 'pct' }, `${done}/${total}`));
}

// Dashboard cell: lifecycle stage (SU / IP / Delivery), phase badge, the
// phase's readiness progress, and initiation tasks still open.
export function lifecycleCell(p) {
  const { h } = ctx;
  const ph = phaseOf(p);
  if (!ph) return h('span', { class: 'muted' }, '—');
  const info = PHASE_INFO[ph] || {};
  const stage = stageOf(p);
  const left = openTasks(p).length;
  return h('div', { class: 'lc-cell' },
    h('div', { class: 'lc-row' }, stage ? h('span', { class: 'stage-chip', title: { SU: 'Starting up a project', IP: 'Initiating a project', Delivery: 'Delivering the project' }[stage] }, stage) : '', lifecycleBadge(p)),
    info.progress ? progressBar(p, info.progress(p), stage === 'IP' ? 'PID' : 'start-up') : '',
    stage === 'IP' && left ? h('span', { class: 'muted small' }, `${left} initiation task${left === 1 ? '' : 's'} open`) : '');
}

// Names already known (stakeholders and SU roles across all projects), for
// suggestions in the people fields.
export function peopleDatalist(id) {
  const names = new Set();
  for (const proj of ctx.state.ws.projects) {
    for (const s of proj.stakeholders) if (filled(s.name)) names.add(s.name.trim());
    const { roles, board } = proj.lifecycle.su;
    [roles.executive, roles.projectManager, proj.lifecycle.mandate.originator, ...board.map(b => b.name)]
      .forEach(n => filled(n) && names.add(n.trim()));
  }
  return ctx.h('datalist', { id }, [...names].sort().map(n => ctx.h('option', { value: n })));
}

export const withList = (field, listId) => { field.querySelector('input').setAttribute('list', listId); return field; };

// ---------------------------------------------------------------------------
// Quick capture: Project Mandate
// ---------------------------------------------------------------------------

export function captureMandate() {
  const { h } = ctx;
  const field = (id, label, input, { hint, wide } = {}) =>
    h('div', { class: wide ? 'span-all' : '' }, h('label', { for: id }, label), input, hint ? h('p', { class: 'hint' }, hint) : '');
  const title = h('input', { id: 'mm_title', name: 'title', required: true, placeholder: 'A short name for the idea' });
  const problem = h('textarea', { id: 'mm_problem', name: 'problem', placeholder: 'What problem or opportunity is this? What happens if we do nothing?' });
  const originator = h('input', { id: 'mm_orig', name: 'originator', list: 'peopleListMandate', placeholder: 'Who pitched it' });
  const received = h('input', { id: 'mm_recv', name: 'received', type: 'date', value: ctx.todayISO() });
  const alignment = h('select', { id: 'mm_align', name: 'alignment' },
    h('option', { value: '' }, '—'), STRATEGIC_ALIGNMENT.map(o => h('option', { value: o }, o)));

  ctx.openModal({
    title: 'Capture a project mandate',
    body: h('div', {},
      h('p', { class: 'hint', style: 'margin-top:0' }, 'Just the idea for now. You can promote it to Starting Up when you are ready to draft the start-up products.'),
      h('div', { class: 'grid cols-2' },
        field('mm_title', 'Title *', title, { wide: true }),
        field('mm_problem', 'Description / problem statement', withDictation(problem), { wide: true }),
        field('mm_orig', 'Originator', originator),
        field('mm_recv', 'Date received', received),
        field('mm_align', 'Strategic alignment', alignment)),
      peopleDatalist('peopleListMandate')),
    onSave: () => {
      const p = ctx.newProject(title.value.trim());
      movePhase(p, PHASES.MANDATE, 'Mandate captured');
      Object.assign(p.lifecycle.mandate, {
        problem: problem.value, originator: originator.value.trim(), received: received.value, alignment: alignment.value
      });
      ctx.change(p, () => ctx.state.ws.projects.push(p));
      ctx.go(`#/project/${p.id}/startup/mandate`);
      if (ctx.afterNewProject) ctx.afterNewProject(p);
    }
  });
}

// ---------------------------------------------------------------------------
// The SU workspace tab
// ---------------------------------------------------------------------------

function defaultStep(p) {
  const ph = phaseOf(p);
  if (ph === PHASES.MANDATE) return 'mandate';
  if (ph === PHASES.AWAITING || ph === PHASES.APPROVED || ph === PHASES.SHELVED) return 'gate';
  const firstOpen = STEPS.find(([k]) => stepDone(p, k) === false);
  return firstOpen ? firstOpen[0] : 'brief';
}

export function startupTab(p, sub) {
  const { h } = ctx;
  const ph = phaseOf(p);
  if (!ph) return notTrackedCard(p);

  // Progressive disclosure: a mandate shows only the mandate step.
  const steps = ph === PHASES.MANDATE ? STEPS.slice(0, 1) : STEPS;
  const step = steps.some(([k]) => k === sub) ? sub : defaultStep(p);

  const prog = h('span', {});
  const nav = h('div', { class: 'steps', role: 'tablist', 'aria-label': 'Start-up steps' });
  const refresh = () => {
    prog.replaceChildren(ph === PHASES.MANDATE ? '' : progressBar(p));
    nav.replaceChildren(...steps.map(([k, label]) => {
      const done = stepDone(p, k);
      const mark = done === true ? h('span', { class: 'mark done', 'aria-label': 'complete' }, '✓')
        : done === false ? h('span', { class: 'mark', 'aria-label': 'not complete' }, '○') : '';
      return h('button', { type: 'button', role: 'tab', class: k === step ? 'active' : '', 'aria-selected': k === step ? 'true' : 'false',
        onclick: () => ctx.go(`#/project/${p.id}/startup/${k}`) }, mark, label);
    }));
  };
  refresh();

  const sections = {
    mandate: () => mandateSection(p, refresh),
    roles: () => rolesSection(p, refresh),
    lessons: () => lessonsSection(p, refresh),
    business: () => businessSection(p, refresh),
    approach: () => approachSection(p, refresh),
    plan: () => planSection(p),
    brief: () => h('div', { class: 'card' },
      h('div', { class: 'card-head no-print' }, h('h2', {}, 'Project brief'),
        h('button', { type: 'button', class: 'primary small', onclick: () => ctx.go(`#/brief/${p.id}`) }, 'Open printable brief')),
      h('p', { class: 'hint no-print' }, 'Compiled automatically from the other steps. Edit those steps to change it.'),
      briefDoc(p, { embedded: true })),
    gate: () => gateSection(p)
  };

  return h('div', {},
    h('div', { class: 'card su-head' },
      h('div', { class: 'card-head' },
        h('div', { class: 'su-title' }, h('h2', {}, 'Starting up a project (SU)'), lifecycleBadge(p), prog),
        h('div', { class: 'su-actions no-print' }, phaseActions(p))),
      phaseMessage(p)),
    nav,
    sections[step]());
}

function notTrackedCard(p) {
  const { h } = ctx;
  const start = () => { ctx.change(p, () => movePhase(p, PHASES.STARTING_UP, 'SU workflow started for an existing project')); ctx.render(); };
  const asMandate = () => { ctx.change(p, () => movePhase(p, PHASES.MANDATE, 'Captured as a mandate')); ctx.render(); };
  return h('div', { class: 'card welcome' },
    h('h2', {}, 'Starting up a project (SU)'),
    h('p', {}, 'This project was added before Charter tracked start-up, so it isn\'t in the SU workflow. Nothing about it has changed.'),
    h('p', {}, 'Start the workflow to record the mandate, team, outline business case, approach and initiation plan, then take it to the project board for a gate decision.'),
    h('div', { class: 'su-actions' },
      h('button', { type: 'button', class: 'primary', onclick: start }, 'Start the SU workflow'),
      h('button', { type: 'button', onclick: asMandate }, 'Treat it as a mandate first')));
}

export function shelve(p) {
  const why = prompt(`Shelve "${p.name}"? You can reopen it as a mandate later.\n\nReason (optional):`);
  if (why === null) return;
  ctx.change(p, () => movePhase(p, PHASES.SHELVED, why.trim() || 'Shelved'));
  ctx.render();
}

function submit(p) {
  const { done, total } = suProgress(p);
  if (done < total && !confirm(`Only ${done} of ${total} readiness items are complete. Submit to the project board anyway?`)) return;
  ctx.change(p, () => submitForGate(p));
  ctx.go(`#/project/${p.id}/startup/gate`);
  ctx.toast('Submitted for a gate decision.');
}

function phaseActions(p) {
  const { h } = ctx;
  const ph = phaseOf(p);
  const btn = (label, fn, cls = '') => h('button', { type: 'button', class: cls, onclick: fn }, label);
  const out = [];
  if (ph === PHASES.MANDATE) {
    out.push(btn('Promote to Starting Up', () => {
      ctx.change(p, () => movePhase(p, PHASES.STARTING_UP, 'Promoted from mandate'));
      ctx.go(`#/project/${p.id}/startup/roles`);
    }, 'primary'));
  }
  if (canMove(p, PHASES.AWAITING)) out.push(btn('Submit for gate decision', () => submit(p), 'primary'));
  if (ph === PHASES.AWAITING) {
    out.push(btn('Record decision', () => ctx.go(`#/project/${p.id}/startup/gate`), 'primary'));
    out.push(btn('Withdraw submission', () => {
      if (!confirm('Withdraw the submission and go back to drafting?')) return;
      ctx.change(p, () => withdrawSubmission(p));
      ctx.render();
    }));
  }
  if (SU_PHASES.includes(ph) && ph !== PHASES.AWAITING && canMove(p, PHASES.SHELVED)) out.push(btn('Shelve', () => shelve(p), 'danger'));
  if (canMove(p, PHASES.MANDATE) && ph === PHASES.SHELVED) {
    out.push(btn('Reopen as mandate', () => { ctx.change(p, () => movePhase(p, PHASES.MANDATE, 'Reopened')); ctx.render(); }, 'primary'));
  }
  if (!SU_PHASES.includes(ph) && ph !== PHASES.SHELVED) out.push(btn('Go to Initiation (IP)', () => ctx.go(`#/project/${p.id}/initiation`), 'primary'));
  return out;
}

function phaseMessage(p) {
  const { h, fmtDate } = ctx;
  const ph = phaseOf(p);
  const when = e => e ? fmtDate(e.at.slice(0, 10)) : '';
  const d = lastDecision(p);
  const msg = {
    [PHASES.MANDATE]: 'A raw idea. Check the mandate, then promote it to Starting Up to draft the start-up products.',
    [PHASES.STARTING_UP]: 'Draft the start-up products step by step. When the readiness checklist is complete, submit them to the project board.',
    [PHASES.REVISIONS]: ['The project board asked for revisions', d && d.date ? ` on ${fmtDate(d.date)}` : '', d && d.notes ? `: "${d.notes}"` : '.', ' Update the products, then submit again.'].join(''),
    [PHASES.AWAITING]: `Submitted to the project board on ${fmtDate((openGate(p) || {}).submitted) || when(lastHistory(p, ph))}. Record its decision under Readiness & gate.`,
    [PHASES.APPROVED]: `The project board authorised initiation${d && d.date ? ' on ' + fmtDate(d.date) : ''}${d && d.approver ? ' (' + d.approver + ')' : ''}. The project is now in the Initiation stage, where the Project Initiation Documentation (PID) is prepared.`,
    [PHASES.SHELVED]: (() => { const e = lastHistory(p, ph); return `Shelved${e ? ' on ' + when(e) : ''}${e && e.note && e.note !== 'Shelved' ? ': "' + e.note + '"' : ''}. Reopen it as a mandate to pick it up again.`; })()
  }[ph] || (d ? `Start-up is complete: the project board authorised initiation${d.date ? ' on ' + fmtDate(d.date) : ''}. The project is now at "${ph}".` : '');
  return msg ? h('p', { class: 'hint', style: 'margin:0' }, msg) : '';
}

// ---- Steps -------------------------------------------------------------------

export const card = (title, help, ...kids) => ctx.h('div', { class: 'card' }, ctx.h('h2', {}, title), help ? ctx.h('p', { class: 'hint' }, help) : '', ...kids);

function mandateSection(p, refresh) {
  const { h, bound } = ctx;
  const m = 'lifecycle.mandate';
  return card('Project mandate', 'The trigger for the project: whatever information exists about the idea, from whoever raised it.',
    h('div', { class: 'grid cols-2' },
      bound(p, 'name', { label: 'Title' }),
      withList(bound(p, `${m}.originator`, { label: 'Originator (who pitched it)', onAfter: refresh }), 'peopleList'),
      bound(p, `${m}.received`, { type: 'date', label: 'Date received' }),
      bound(p, `${m}.alignment`, { type: 'select', options: ['', ...STRATEGIC_ALIGNMENT], label: 'Strategic alignment' }),
      bound(p, `${m}.problem`, { type: 'textarea', label: 'Description / problem statement', cls: 'span-all', onAfter: refresh })),
    peopleDatalist('peopleList'));
}

export function rolesSection(p, refresh = () => {}) {
  const { h, bound } = ctx;
  const r = 'lifecycle.su.roles';
  return h('div', {},
    card('Project management team', 'Appointing the Executive and the Project Manager comes first: the Executive owns the business case and chairs the project board; the Project Manager runs the project day to day.',
      h('div', { class: 'grid cols-2' },
        withList(bound(p, `${r}.executive`, { label: 'Executive', onAfter: refresh }), 'peopleList'),
        withList(bound(p, `${r}.projectManager`, { label: 'Project Manager', onAfter: refresh }), 'peopleList'),
        bound(p, `${r}.notes`, { type: 'textarea', label: 'Role responsibilities / notes', cls: 'span-all', placeholder: 'e.g. Executive signs off spend over £10k; PM reports weekly to the Executive' })),
      peopleDatalist('peopleList')),
    listEditor(p, () => p.lifecycle.su.board, {
      title: 'Project board members (optional)', singular: 'board member',
      help: 'The rest of the project board, usually a Senior User and a Senior Supplier, plus any assurance or support roles.',
      fields: [
        { key: 'name', label: 'Name', type: 'text', required: true, list: true, datalist: 'peopleList' },
        { key: 'role', label: 'Role', type: 'select', options: BOARD_ROLES, list: true },
        { key: 'notes', label: 'Responsibilities', type: 'textarea', list: true }
      ]
    }));
}

function lessonsSection(p, refresh) {
  const { h } = ctx;
  const su = p.lifecycle.su;
  const check = h('input', { type: 'checkbox', id: 'su_lessonsReviewed', checked: su.lessonsReviewed });
  check.addEventListener('change', () => { ctx.change(p, () => { su.lessonsReviewed = check.checked; }); refresh(); });
  const editor = listEditor(p, () => su.lessons, {
    title: 'Lessons from past projects', singular: 'lesson',
    help: 'PRINCE2 principle: learn from experience. Look at previous projects, here and elsewhere, for lessons that apply to this one.',
    extra: h('button', { type: 'button', class: 'small no-print', onclick: () => pickPastLessons(p) }, 'From other projects…'),
    fields: [
      { key: 'title', label: 'Lesson', type: 'text', required: true, list: true, wide: true },
      { key: 'source', label: 'Source project', type: 'text', list: true },
      { key: 'action', label: 'Action / impact on this project', type: 'textarea', list: true }
    ]
  });
  editor.append(h('label', { for: 'su_lessonsReviewed', class: 'check' }, check, ' We looked, and no lessons apply to this project'));
  return editor;
}

// Copy entries from other projects' lessons logs into this project's SU lessons.
function pickPastLessons(p) {
  const { h } = ctx;
  const found = [];
  for (const proj of ctx.state.ws.projects) {
    if (proj === p) continue;
    for (const l of proj.lessons) found.push({ proj, l });
  }
  if (!found.length) { ctx.toast('No other project has anything in its lessons log yet.'); return; }
  const boxes = found.map(({ proj, l }, i) => {
    const box = h('input', { type: 'checkbox', id: `pl_${i}` });
    return { box, proj, l, row: h('label', { for: `pl_${i}`, class: 'check pick' }, box, ' ',
      h('span', {}, h('strong', {}, proj.name), ` · ${l.type || 'Lesson'}: `, ctx.truncate(l.lesson, 160))) };
  });
  ctx.openModal({
    title: 'Lessons from other projects',
    body: h('div', { class: 'pick-list' }, boxes.map(b => b.row)),
    onSave: () => {
      const chosen = boxes.filter(b => b.box.checked);
      ctx.change(p, () => {
        for (const { proj, l } of chosen) {
          p.lifecycle.su.lessons.push({ id: newId(), title: l.lesson, source: proj.name, action: l.recommendation || '' });
        }
      });
      ctx.render();
      if (chosen.length) ctx.toast(`Added ${chosen.length} lesson(s).`);
    }
  });
}

// Confidence selector and assumption note for one field. metaPath points at
// its { confidence, note } object.
export function confidenceControls(p, metaPath, onAfter) {
  const { h, bound } = ctx;
  return h('div', { class: 'conf-row' },
    bound(p, `${metaPath}.confidence`, { type: 'select', options: ['', ...CONFIDENCE], label: 'Confidence', onAfter }),
    bound(p, `${metaPath}.note`, { label: 'Assumption note', placeholder: 'What is being assumed or guessed?', onAfter }));
}

function businessSection(p, refresh) {
  const { h, bound } = ctx;
  const placeholders = { costRange: 'e.g. £20,000 – £35,000', timescale: 'e.g. 6–9 months; live by Q3 2027' };
  return card('Outline business case', 'Why the project is worth doing, at a high level. The Executive owns it. Mark how sure you are of each part: anything that is a Guess, or still blank, becomes a suggested task in the initiation stage plan.',
    h('div', { class: 'grid' }, OBC_FIELDS.map(f => h('div', { class: 'conf-field' },
      bound(p, `lifecycle.su.obc.${f.key}`, { type: placeholders[f.key] ? 'text' : 'textarea', label: f.label, placeholder: placeholders[f.key], onAfter: refresh }),
      confidenceControls(p, `lifecycle.su.obcMeta.${f.key}`, refresh)))));
}

// Suggested tasks (from guesses, lessons, board conditions, PID gaps) with
// one-click "Add to Initiation Stage Plan".
export function suggestionsCard(p) {
  const { h } = ctx;
  const list = suggestedTasks(p);
  if (!list.length) return '';
  const add = s => { ctx.change(p, () => addSuggestedTask(p, s)); ctx.render(); ctx.toast(`Added: ${s.task}`); };
  const addAll = items => { ctx.change(p, () => items.forEach(s => addSuggestedTask(p, s))); ctx.render(); ctx.toast(`Added ${items.length} task(s).`); };
  const dismiss = s => { ctx.change(p, () => dismissSuggestion(p, s.key)); ctx.render(); };
  // PID gaps mirror the readiness checklist, so they sit folded away.
  const main = list.filter(s => s.source !== 'PID Gap');
  const gaps = list.filter(s => s.source === 'PID Gap');
  const row = s => h('li', {},
    h('div', {}, h('span', { class: 'badge grey' }, s.source), ' ', h('strong', {}, s.task), h('div', { class: 'hint' }, s.why)),
    h('div', { class: 'su-actions no-print' },
      h('button', { type: 'button', class: 'primary small', onclick: () => add(s) }, 'Add to Initiation Stage Plan'),
      h('button', { type: 'button', class: 'small', title: 'Hide this suggestion', onclick: () => dismiss(s) }, 'Dismiss')));
  return h('div', { class: 'card suggest' },
    h('div', { class: 'card-head' }, h('h2', {}, `Suggested tasks (${main.length})`),
      main.length > 1 ? h('button', { type: 'button', class: 'small no-print', onclick: () => addAll(main) }, 'Add all') : ''),
    h('p', { class: 'hint' }, 'From guesses and gaps in the business case, lessons from past projects, and project board conditions.'),
    h('ul', { class: 'suggest-list' }, main.map(row)),
    gaps.length ? h('details', { class: 'suggest-gaps' },
      h('summary', {}, `PID gaps (${gaps.length}): unfinished PID sections you can turn into tasks`),
      h('ul', { class: 'suggest-list' }, gaps.map(row))) : '');
}

function approachSection(p, refresh) {
  const { h, bound } = ctx;
  const a = 'lifecycle.su.approach';
  return card('Project approach', 'How the work will be delivered: built in-house, bought, or a mix, and the delivery method. This shapes the initiation stage plan.',
    h('div', { class: 'grid cols-2' },
      bound(p, `${a}.type`, { type: 'select', options: ['', ...APPROACHES], label: 'Delivery approach', onAfter: refresh }),
      h('div', {}),
      bound(p, `${a}.rationale`, { type: 'textarea', label: 'Rationale', cls: 'span-all', placeholder: 'Why this approach? Options considered, constraints, standards to follow…', onAfter: refresh })));
}

function planSection(p) {
  const { h, fmtNum, fmtMoney, fmtDate } = ctx;
  const items = p.lifecycle.su.initiationPlan;
  const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
  const effort = items.reduce((s, i) => s + num(i.effort), 0);
  const cost = items.reduce((s, i) => s + num(i.cost), 0);
  const end = items.map(i => i.target).filter(Boolean).sort().at(-1);
  const editor = listEditor(p, () => p.lifecycle.su.initiationPlan, {
    title: 'Initiation stage plan', singular: 'task', sort: 'target',
    help: 'Only the next stage: the work needed to produce the Project Initiation Documentation. Later stages are planned during initiation.',
    fields: [
      { key: 'task', label: 'Task', type: 'text', required: true, list: true, wide: true },
      { key: 'source', label: 'Source', type: 'select', options: TASK_SOURCES, list: true },
      { key: 'owner', label: 'Owner', type: 'text', list: true, datalist: 'peopleList' },
      { key: 'target', label: 'Target date', type: 'date', list: true },
      { key: 'effort', label: 'Effort (days)', type: 'number', list: true },
      { key: 'cost', label: 'Cost (£)', type: 'number', list: true, money: true }
    ],
    afterSave: t => { t.status ||= 'To Do'; }
  });
  if (items.length) {
    editor.append(h('div', { class: 'stats', style: 'margin:.75rem 0 0' },
      h('div', { class: 'stat' }, h('div', { class: 'v' }, items.length), h('div', { class: 'l' }, `Tasks (${items.filter(i => i.status === 'Done').length} done)`)),
      h('div', { class: 'stat' }, h('div', { class: 'v' }, fmtNum(effort) || 0), h('div', { class: 'l' }, 'Effort (days)')),
      h('div', { class: 'stat' }, h('div', { class: 'v' }, fmtMoney(cost) || '£0'), h('div', { class: 'l' }, 'Cost to plan initiation')),
      h('div', { class: 'stat' }, h('div', { class: 'v' }, end ? fmtDate(end) : '—'), h('div', { class: 'l' }, 'Initiation planned to finish'))));
  }
  editor.append(peopleDatalist('peopleList'));
  return h('div', {}, suggestionsCard(p), editor);
}

// ---- Readiness checklist and gate decision -----------------------------------

function gateSection(p) {
  const { h, fmtDate } = ctx;
  const ph = phaseOf(p);
  const list = suChecklist(p);
  const { done, total } = suProgress(p);

  const checklist = checklistCard('Readiness checklist', list, step => `#/project/${p.id}/startup/${step}`,
    canMove(p, PHASES.AWAITING) ? h('div', { class: 'no-print', style: 'margin-top:.75rem' },
      h('button', { type: 'button', class: 'primary', onclick: () => submit(p) }, 'Submit for gate decision')) : '');

  const panel = ph === PHASES.AWAITING ? gatePanel(p, 'SU', {
    title: 'Project board review',
    help: 'Directing a Project: the board decides whether to authorise initiation. Approving moves the project into the Initiation stage and copies the mandate and outline business case into the project\'s main records where those are still empty.',
    approved: 'Approved: the project is ready for the Initiation stage.'
  }) : '';

  return h('div', {}, panel, checklist, gateHistory(p, 'SU'));
}

// Checklist card shared by the gates. items: [{ step, label, done }]; stepHref
// turns a step into a link.
export function checklistCard(title, items, stepHref, extra = '') {
  const { h } = ctx;
  const done = items.filter(c => c.done).length;
  return card(title, `${done} of ${items.length} complete.`,
    h('ul', { class: 'checklist' }, items.map(c => h('li', { class: c.done ? 'done' : '' },
      h('span', { class: 'mark' + (c.done ? ' done' : '') }, c.done ? '✓' : '○'),
      h('button', { type: 'button', class: 'link', onclick: () => ctx.go(stepHref(c.step)) }, c.label)))),
    extra);
}

export function gateHistory(p, key) {
  const { h, fmtDate } = ctx;
  const gates = gatesOf(p, key).slice().reverse();
  return card(key === 'IP' ? 'Gate 2 history' : 'Gate history', '',
    gates.length ? h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Submitted', 'Readiness', 'Decision', 'Date', 'Approver', 'Notes / conditions'].map(t => h('th', {}, t)))),
      h('tbody', {}, gates.map(g => h('tr', {},
        h('td', {}, fmtDate(g.submitted)), h('td', {}, g.readiness || ''),
        h('td', {}, g.decision ? ctx.badge(g.decision, (PHASE_INFO[phaseForDecision(g.decision)] || {}).cls) : ctx.badge('Awaiting', 'amber')),
        h('td', {}, fmtDate(g.date)), h('td', {}, g.approver || ''), h('td', { class: 'pre' }, g.notes || '')))))) :
      h('p', { class: 'empty' }, 'Not submitted to the project board yet.'),
    p.lifecycle.history.length ? h('details', { class: 'no-print', style: 'margin-top:.75rem' },
      h('summary', {}, 'Status changes'),
      h('ul', { class: 'feed' }, p.lifecycle.history.slice().reverse().map(e => h('li', {},
        h('div', { class: 'when' }, new Date(e.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })),
        h('div', { class: 'body' }, `${e.from || 'Not tracked'} → ${e.to}${e.note ? ' · ' + e.note : ''}`))))) : '');
}

// The project board's decision form for a gate (see registerGate in lifecycle.js).
export function gatePanel(p, key, { title, help, approved }) {
  const { h } = ctx;
  const def = gateDef(key);
  const dec = h('select', { id: 'g_dec' }, h('option', { value: '' }, '— choose —'), Object.keys(def.decisions).map(o => h('option', { value: o }, o)));
  const date = h('input', { id: 'g_date', type: 'date', value: ctx.todayISO() });
  const approver = h('input', { id: 'g_appr', value: p.lifecycle.su.roles.executive, list: 'peopleList' });
  const notes = h('textarea', { id: 'g_notes', placeholder: 'Conditions of approval, revisions needed, or why it was shelved' });
  const record = () => {
    if (!dec.value) { ctx.toast('Choose a decision first.'); dec.focus(); return; }
    if (def.decisions[dec.value] === PHASES.SHELVED && !confirm('Shelve this project? It can be picked up again later.')) return;
    ctx.change(p, () => decideGate(p, key, { decision: dec.value, date: date.value, approver: approver.value.trim(), notes: notes.value }));
    ctx.render();
    ctx.toast(dec.value === def.approve ? approved : `Recorded: ${dec.value}.`, 5000);
  };
  const field = (id, label, el, cls = '') => h('div', { class: cls }, h('label', { for: id }, label), el);
  return h('div', { class: 'card gate-panel' },
    h('h2', {}, title),
    h('p', { class: 'hint' }, help),
    h('div', { class: 'grid cols-3' },
      field('g_dec', 'Decision', dec), field('g_date', 'Decision date', date), field('g_appr', 'Approver', approver),
      field('g_notes', 'Decision notes / conditions', withDictation(notes), 'span-all')),
    peopleDatalist('peopleList'),
    h('div', { style: 'margin-top:.75rem' }, h('button', { type: 'button', class: 'primary', onclick: record }, 'Record decision')));
}

// ---------------------------------------------------------------------------
// A small add/edit/remove list for the nested SU lists (board, lessons, plan)
// ---------------------------------------------------------------------------

// def: { title, singular, help, fields, sort, extra, rowActions(item) => [buttons], afterSave(item) }
export function listEditor(p, getItems, def) {
  const { h, fmtDate, fmtMoney, fmtNum, truncate } = ctx;
  let items = getItems();
  if (def.sort) items = items.slice().sort((a, b) => String(a[def.sort] || '~').localeCompare(String(b[def.sort] || '~')));
  const cols = def.fields.filter(f => f.list);
  const cell = (f, it) => {
    const v = it[f.key];
    if (f.type === 'date') return h('td', {}, fmtDate(v));
    if (f.type === 'checkbox') return h('td', {}, v ? '✓' : '');
    if (f.badge) return h('td', {}, v ? ctx.badge(v, f.badge(v)) : '');
    if (f.type === 'number') return h('td', {}, f.money ? fmtMoney(v) : fmtNum(v));
    if (f.type === 'textarea') return h('td', { class: 'pre' }, truncate(v));
    return h('td', {}, v || '');
  };
  return h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', {}, def.title),
      h('div', { class: 'su-actions' }, def.extra || '',
        h('button', { type: 'button', class: 'primary small no-print', onclick: () => editListItem(p, getItems, def, null) }, `+ Add ${def.singular}`))),
    def.help ? h('p', { class: 'hint' }, def.help) : '',
    items.length ? h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, cols.map(f => h('th', {}, f.label)), def.rowActions ? h('th', { class: 'no-print' }, '') : '')),
      h('tbody', {}, items.map(it => h('tr', { class: 'clickable', onclick: () => editListItem(p, getItems, def, it) }, cols.map(f => cell(f, it)),
        def.rowActions ? h('td', { class: 'no-print', onclick: e => e.stopPropagation() }, def.rowActions(it)) : '')))))
      : h('p', { class: 'empty' }, `No ${def.singular}s yet.`));
}

function editListItem(p, getItems, def, item) {
  const { h } = ctx;
  const isNew = !item;
  const values = item || {};
  const controls = def.fields.map(f => {
    const id = 'li_' + f.key;
    const v = values[f.key] ?? '';
    let input;
    if (f.type === 'select') input = h('select', { id, name: f.key, value: v }, h('option', { value: '' }, '—'), f.options.map(o => h('option', { value: o }, o)));
    else if (f.type === 'textarea') input = h('textarea', { id, name: f.key, value: v, required: f.required });
    else if (f.type === 'checkbox') return h('div', {}, h('label', { for: id, class: 'check' }, h('input', { id, name: f.key, type: 'checkbox', checked: !!values[f.key] }), ' ', f.label));
    else input = h('input', { id, name: f.key, type: f.type, value: v, required: f.required, step: f.type === 'number' ? 'any' : null, min: f.type === 'number' ? 0 : null, list: f.datalist || null });
    return h('div', { class: f.wide || f.type === 'textarea' ? 'span-all' : '' },
      h('label', { for: id }, f.label + (f.required ? ' *' : '')), f.type === 'textarea' ? withDictation(input) : input);
  });
  ctx.openModal({
    title: `${isNew ? 'Add' : 'Edit'} ${def.singular}`,
    body: h('div', {}, h('div', { class: 'grid cols-2' }, controls), peopleDatalist('peopleList')),
    onDelete: isNew ? null : () => {
      if (!confirm(`Remove this ${def.singular}?`)) return false;
      ctx.change(p, () => {
        const arr = getItems();
        const i = arr.indexOf(item);
        if (i >= 0) arr.splice(i, 1);
      });
      ctx.render();
    },
    onSave: form => {
      const out = item || { id: newId() };
      ctx.change(p, () => {
        for (const f of def.fields) out[f.key] = f.type === 'checkbox' ? form.elements[f.key].checked : form.elements[f.key].value;
        if (def.afterSave) def.afterSave(out);
        if (isNew) getItems().push(out);
      });
      ctx.render();
    }
  });
}

// ---------------------------------------------------------------------------
// Project Brief: compiled, read-only, printable
// ---------------------------------------------------------------------------

export function briefDoc(p, { embedded = false } = {}) {
  const { h, fmtDate, fmtMoney, fmtNum } = ctx;
  const { mandate, su } = p.lifecycle;
  const none = h('span', { class: 'muted' }, 'Not yet provided');
  const text = v => filled(v) ? h('p', { class: 'pre' }, v) : h('p', {}, none);
  const kv = rows => h('table', { class: 'kv' }, h('tbody', {}, rows.map(([k, v]) =>
    h('tr', {}, h('th', {}, k), h('td', { class: 'pre' }, filled(v) ? v : none)))));
  const tbl = (heads, rows, empty) => rows.length
    ? h('table', {}, h('thead', {}, h('tr', {}, heads.map(x => h('th', {}, x)))), h('tbody', {}, rows.map(r => h('tr', {}, r.map(c => h('td', { class: 'pre' }, c ?? ''))))))
    : h('p', { class: 'empty' }, empty);
  const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
  const plan = su.initiationPlan.slice().sort((a, b) => String(a.target || '~').localeCompare(String(b.target || '~')));
  const d = lastDecision(p);
  const H = embedded ? 'h3' : 'h2';
  const { done, total } = suProgress(p);

  return h('div', { class: 'report brief' },
    embedded ? '' : h('h1', {}, `Project brief: ${p.name}`),
    h('p', { class: 'muted' }, [
      p.reference, `Status: ${phaseOf(p) || p.status}`, `Readiness ${done}/${total}`, `Prepared ${fmtDate(ctx.todayISO())}`
    ].filter(Boolean).join(' · ')),
    h('section', {}, h(H, {}, '1. Background (project mandate)'),
      kv([['Originator', mandate.originator], ['Date received', fmtDate(mandate.received)], ['Strategic alignment', mandate.alignment]]),
      h('h4', {}, 'Problem statement'), text(mandate.problem)),
    h('section', {}, h(H, {}, '2. Outline business case'),
      kv(OBC_FIELDS.map(f => {
        const m = su.obcMeta[f.key];
        const v = filled(su.obc[f.key]) ? su.obc[f.key] + (m.confidence ? ` [${m.confidence}${m.note ? ': ' + m.note : ''}]` : '') : '';
        return [f.label, v];
      }))),
    h('section', {}, h(H, {}, '3. Project approach'),
      kv([['Delivery approach', su.approach.type], ['Rationale', su.approach.rationale]])),
    h('section', {}, h(H, {}, '4. Project management team'),
      kv([['Executive', su.roles.executive], ['Project Manager', su.roles.projectManager]]),
      su.board.length ? tbl(['Board member', 'Role', 'Responsibilities'], su.board.map(b => [b.name, b.role, b.notes]), '') : '',
      filled(su.roles.notes) ? [h('h4', {}, 'Role notes'), text(su.roles.notes)] : ''),
    h('section', {}, h(H, {}, '5. Lessons from past projects'),
      tbl(['Lesson', 'Source', 'Action / impact'], su.lessons.map(l => [l.title, l.source, l.action]),
        su.lessonsReviewed ? 'Reviewed: no lessons apply.' : 'None recorded.')),
    h('section', {}, h(H, {}, '6. Initiation stage plan'),
      tbl(['Task', 'Source', 'Owner', 'Target', 'Effort (days)', 'Cost', 'Status'],
        plan.map(t => [t.task, t.source, t.owner, fmtDate(t.target), fmtNum(t.effort), fmtMoney(t.cost), t.status]), 'No tasks yet.'),
      plan.length ? h('p', { class: 'muted' }, `Total: ${fmtNum(plan.reduce((s, t) => s + num(t.effort), 0)) || 0} days, ${fmtMoney(plan.reduce((s, t) => s + num(t.cost), 0)) || '£0'}.`) : ''),
    d ? h('section', {}, h(H, {}, '7. Project board decision'),
      kv([['Decision', d.decision], ['Date', fmtDate(d.date)], ['Approver', d.approver], ['Notes / conditions', d.notes]])) : '');
}

export function renderBriefPage(main, p) {
  const { h } = ctx;
  main.replaceChildren(
    h('div', { class: 'no-print', style: 'margin-bottom:1rem' },
      h('button', { type: 'button', onclick: () => ctx.go(`#/project/${p.id}/startup/brief`) }, '← Back to start-up'), ' ',
      h('button', { type: 'button', class: 'primary', onclick: () => window.print() }, 'Print / save as PDF')),
    h('div', { class: 'card' }, briefDoc(p)));
}
