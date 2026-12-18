// The PRINCE2 project lifecycle, as data and rules with no DOM.
//
// This file holds the core (phases, transitions, gates, extension hooks) and
// the first stage, Starting up a Project (SU): from a raw idea (the project
// mandate) to the project board's decision to authorise initiation.
//
// Later stages plug in without editing this file: initiation.js adds the
// Initiating a Project (IP) phases with registerPhase(), its moves with
// registerTransitions(), its board decision with registerGate() and its data
// with registerExtension().

export const PHASES = {
  NONE: '',                                  // projects created before the lifecycle existed
  MANDATE: 'Mandate',
  STARTING_UP: 'Starting Up',
  AWAITING: 'Awaiting Gate Decision',
  REVISIONS: 'Revisions Requested',
  APPROVED: 'Approved (Initiation)',
  SHELVED: 'Shelved'
};

const SU = 'Starting up a project (SU)';
const DP = 'Directing a project (DP)';
const IP = 'Initiating a project (IP)';

// For each phase:
//   cls      badge colour
//   status   overall project status set on entering it (null = leave as is)
//   process  PRINCE2 process set on entering it (null = leave as is)
//   stage    lifecycle stage shown on the dashboard: 'SU', 'IP', 'Delivery'
//   tab      project tab that opens by default while in this phase
//   progress optional p => { done, total, pct, label } shown on the dashboard
//   onEnter  optional p => void, run after moving into the phase
export const PHASE_INFO = {
  [PHASES.NONE]: { cls: 'grey', status: null, process: null },
  [PHASES.MANDATE]: { cls: 'grey', status: 'Proposed', process: SU, stage: 'SU', tab: 'startup' },
  [PHASES.STARTING_UP]: { cls: 'blue', status: 'Starting up', process: SU, stage: 'SU', tab: 'startup', progress: p => suProgress(p) },
  [PHASES.AWAITING]: { cls: 'amber', status: 'Starting up', process: DP, stage: 'SU', tab: 'startup', progress: p => suProgress(p) },
  [PHASES.REVISIONS]: { cls: 'red', status: 'Starting up', process: SU, stage: 'SU', tab: 'startup', progress: p => suProgress(p) },
  [PHASES.APPROVED]: { cls: 'green', status: 'Initiation', process: IP, stage: 'IP' },
  [PHASES.SHELVED]: { cls: 'grey', status: 'On hold', process: null }
};

const TRANSITIONS = {
  [PHASES.NONE]: [PHASES.MANDATE, PHASES.STARTING_UP],
  [PHASES.MANDATE]: [PHASES.STARTING_UP, PHASES.SHELVED],
  [PHASES.STARTING_UP]: [PHASES.AWAITING, PHASES.SHELVED],
  [PHASES.REVISIONS]: [PHASES.AWAITING, PHASES.SHELVED],
  // Starting Up here = the project manager withdraws the submission.
  [PHASES.AWAITING]: [PHASES.APPROVED, PHASES.REVISIONS, PHASES.SHELVED, PHASES.STARTING_UP],
  [PHASES.APPROVED]: [PHASES.SHELVED],
  [PHASES.SHELVED]: [PHASES.MANDATE]
};

// SU phases, in which the SU workspace is the project's main view.
export const PRE_PROJECT = [PHASES.MANDATE, PHASES.STARTING_UP, PHASES.AWAITING, PHASES.REVISIONS];
export const SU_PHASES = PRE_PROJECT;
// Phases in which the SU products are being drafted (counted on the dashboard).
export const DRAFTING = [PHASES.STARTING_UP, PHASES.REVISIONS];

// ---- Extension points -------------------------------------------------------

export function registerPhase(name, info) { PHASE_INFO[name] = { ...(PHASE_INFO[name] || {}), ...info }; TRANSITIONS[name] ??= []; }
export function registerTransitions(from, tos) { (TRANSITIONS[from] ??= []).push(...tos.filter(t => !TRANSITIONS[from].includes(t))); }

// A stage's data: newData() gives its empty block (stored at lifecycle[key]),
// normalise(lifecycle) fills in anything missing from older files.
const EXTENSIONS = [];
export function registerExtension(ext) { EXTENSIONS.push(ext); }

// A project board decision point.
//   awaiting    phase while the board considers it
//   withdrawTo  phase to return to if the submission is withdrawn
//   decisions   { 'Decision label': phase it leads to }
//   approve     the decision label that means "yes"
//   progress    p => { done, total } readiness at submission
//   onApprove   optional p => void
const GATES = {};
export function registerGate(key, def) { GATES[key] = def; }
export const gateDef = key => GATES[key];
export const phaseForDecision = decision => {
  for (const g of Object.values(GATES)) if (g.decisions[decision]) return g.decisions[decision];
  return null;
};

// ---- Lists --------------------------------------------------------------------

export const STRATEGIC_ALIGNMENT = [
  'Growth', 'Efficiency / cost saving', 'Compliance / regulatory', 'Customer / service improvement',
  'Digital / technology', 'People / culture', 'Sustainability', 'Business as usual', 'Other'
];
export const APPROACHES = ['Build (in-house)', 'Buy (off the shelf)', 'Hybrid (buy and adapt)', 'Agile', 'Waterfall', 'Other'];
export const BOARD_ROLES = ['Senior User', 'Senior Supplier', 'Project Assurance', 'Change Authority', 'Project Support', 'Other'];
export const CONFIDENCE = ['Guess', 'Estimate', 'Verified'];
export const TASK_SOURCES = ['Assumption', 'Lessons Log', 'Board Condition', 'PID Gap', 'Other'];
export const TASK_STATUSES = ['To Do', 'In Progress', 'Done'];

export const GATE_DECISIONS = {
  'Approve to Initiate': PHASES.APPROVED,
  'Request Revisions': PHASES.REVISIONS,
  'Reject / Shelve': PHASES.SHELVED
};

// The outline business case fields, in order.
export const OBC_FIELDS = [
  { key: 'reasons', label: 'Reasons (why?)', task: 'Confirm the reasons for the project with the Executive' },
  { key: 'benefits', label: 'Expected benefits', task: 'Validate the expected benefits baseline' },
  { key: 'costRange', label: 'Estimated cost range', task: 'Verify the estimated cost range' },
  { key: 'timescale', label: 'High-level timescale', task: 'Verify the high-level timescale' },
  { key: 'risks', label: 'Major risks', task: 'Assess the major risks' }
];

export const today = () => new Date().toISOString().slice(0, 10);
export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const filled = v => typeof v === 'string' ? v.trim() !== '' : v != null && v !== false;
const arr = v => (Array.isArray(v) ? v : []);

export function newLifecycle(phase = PHASES.NONE) {
  const l = {
    phase,
    mandate: { problem: '', originator: '', received: '', alignment: '' },
    su: {
      roles: { executive: '', projectManager: '', notes: '' },
      board: [],                      // { id, name, role, notes }
      lessons: [],                    // { id, title, source, action }
      lessonsReviewed: false,         // "we looked and found nothing relevant"
      obc: { reasons: '', benefits: '', costRange: '', timescale: '', risks: '' },
      obcMeta: Object.fromEntries(OBC_FIELDS.map(f => [f.key, { confidence: '', note: '' }])),
      approach: { type: '', rationale: '' },
      // The Initiation Stage Plan. The same list is the fact-finding tracker
      // during initiation, so tasks carry straight over.
      // { id, task, source, ref, owner, target, effort, cost, status, findings, done, appliedTo }
      initiationPlan: [],
      dismissed: []                   // suggestion keys the user waved away
    },
    gates: [],                        // { id, gate: 'SU' | 'IP' | …, submitted, readiness, decision, date, approver, notes }
    history: []                       // { at, from, to, note }
  };
  for (const ext of EXTENSIONS) l[ext.key] = ext.newData();
  return l;
}

// Fill in anything missing (older files, or files from older versions).
export function normaliseLifecycle(l) {
  const d = newLifecycle();
  if (!l || typeof l !== 'object') return d;
  const su = l.su || {};
  const out = {
    ...d, ...l,
    phase: typeof l.phase === 'string' ? l.phase : '',
    mandate: { ...d.mandate, ...(l.mandate || {}) },
    su: {
      ...d.su, ...su,
      roles: { ...d.su.roles, ...(su.roles || {}) },
      obc: { ...d.su.obc, ...(su.obc || {}) },
      obcMeta: Object.fromEntries(OBC_FIELDS.map(f => [f.key, { ...d.su.obcMeta[f.key], ...((su.obcMeta || {})[f.key] || {}) }])),
      approach: { ...d.su.approach, ...(su.approach || {}) },
      board: arr(su.board), lessons: arr(su.lessons), dismissed: arr(su.dismissed),
      // Tasks from 1.8.0 had only a done tick: give them a status.
      initiationPlan: arr(su.initiationPlan).map(t => ({
        source: '', ref: '', findings: '', ...t,
        status: TASK_STATUSES.includes(t.status) ? t.status : (t.done ? 'Done' : 'To Do')
      })),
      lessonsReviewed: !!su.lessonsReviewed
    },
    gates: arr(l.gates).map(g => ({ ...g, gate: g.gate || 'SU' })),
    history: arr(l.history)
  };
  for (const ext of EXTENSIONS) out[ext.key] = ext.normalise(l[ext.key]);
  return out;
}

export const phaseOf = p => (p.lifecycle && p.lifecycle.phase) || PHASES.NONE;
export const canMove = (p, to) => (TRANSITIONS[phaseOf(p)] || []).includes(to);
export const stageOf = p => (PHASE_INFO[phaseOf(p)] || {}).stage || '';

// Moves a project to another phase, keeping a history and updating its
// overall status and PRINCE2 process to match.
export function movePhase(p, to, note = '') {
  const from = phaseOf(p);
  if (!canMove(p, to)) throw new Error(`A project can't go from "${from || 'not tracked'}" to "${to}".`);
  p.lifecycle.phase = to;
  p.lifecycle.history.push({ at: new Date().toISOString(), from, to, note });
  const info = PHASE_INFO[to] || {};
  if (info.status) p.status = info.status;
  if (info.process) p.process = info.process;
  if (info.onEnter) info.onEnter(p);
}

// ---- Readiness (SU) -----------------------------------------------------------
// What the project board expects to see before it decides. `step` is the SU
// workspace step where the item is filled in.

export function suChecklist(p) {
  const { mandate, su } = p.lifecycle;
  const obcDone = OBC_FIELDS.filter(f => filled(su.obc[f.key])).length;
  return [
    { step: 'mandate', label: 'Mandate: problem statement and originator', done: filled(mandate.problem) && filled(mandate.originator) },
    { step: 'roles', label: 'Executive appointed', done: filled(su.roles.executive) },
    { step: 'roles', label: 'Project Manager appointed', done: filled(su.roles.projectManager) },
    { step: 'lessons', label: 'Lessons from past projects reviewed', done: su.lessons.length > 0 || su.lessonsReviewed },
    { step: 'business', label: `Outline business case (${obcDone} of ${OBC_FIELDS.length} parts)`, done: obcDone === OBC_FIELDS.length },
    { step: 'approach', label: 'Project approach chosen, with rationale', done: filled(su.approach.type) && filled(su.approach.rationale) },
    { step: 'plan', label: 'Initiation stage plan has at least one task', done: su.initiationPlan.length > 0 }
  ];
}

export const progressOf = list => {
  const done = list.filter(c => c.done).length;
  return { done, total: list.length, pct: list.length ? Math.round((done / list.length) * 100) : 0 };
};
export const suProgress = p => progressOf(suChecklist(p));

export function stepDoneIn(list, step) {
  const items = list.filter(c => c.step === step);
  return items.length ? items.every(c => c.done) : null;
}
export const stepDone = (p, step) => stepDoneIn(suChecklist(p), step);

// ---- Initiation tasks and suggestions --------------------------------------------

export const tasksOf = p => p.lifecycle.su.initiationPlan;
export const openTasks = p => tasksOf(p).filter(t => t.status !== 'Done');

// Suggestions providers: p => [{ key, task, source, why }]. A suggestion is
// hidden once a task carries its key (ref) or the user dismisses it.
const SUGGESTERS = [];
export function registerSuggester(fn) { SUGGESTERS.push(fn); }
// Filters: (p, suggestion) => false hides it (e.g. a later stage has resolved it).
const SUGGESTION_FILTERS = [];
export function registerSuggestionFilter(fn) { SUGGESTION_FILTERS.push(fn); }

// Outline business case parts that are a guess, or still blank.
registerSuggester(p => {
  const { obc, obcMeta } = p.lifecycle.su;
  return OBC_FIELDS.filter(f => !filled(obc[f.key]) || obcMeta[f.key].confidence === 'Guess').map(f => ({
    key: `obc:${f.key}`, task: f.task, source: 'Assumption', field: f.key,
    why: !filled(obc[f.key]) ? `${f.label} is blank.` : `${f.label} is marked Guess${obcMeta[f.key].note ? ': ' + obcMeta[f.key].note : '.'}`
  }));
});

// Lessons from past projects that need acting on.
registerSuggester(p => p.lifecycle.su.lessons.map(l => ({
  key: `lesson:${l.id}`, task: `Apply lesson: ${l.title}`, source: 'Lessons Log',
  why: l.action ? `Action: ${l.action}` : `From ${l.source || 'a past project'}.`
})));

// Conditions and revisions the project board set at any gate.
registerSuggester(p => p.lifecycle.gates.filter(g => g.decision && filled(g.notes) && phaseForDecision(g.decision) !== PHASES.SHELVED).map(g => ({
  key: `gate:${g.id}`, task: `Meet board condition: ${g.notes.split('\n')[0].slice(0, 120)}`, source: 'Board Condition',
  why: `${g.decision} (${g.gate} gate${g.date ? ', ' + g.date : ''}): ${g.notes}`
})));

export function suggestedTasks(p) {
  const su = p.lifecycle.su;
  const taken = new Set(su.initiationPlan.map(t => t.ref).filter(Boolean));
  const dismissed = new Set(su.dismissed);
  return SUGGESTERS.flatMap(fn => fn(p)).filter(s => !taken.has(s.key) && !dismissed.has(s.key) && SUGGESTION_FILTERS.every(f => f(p, s) !== false));
}

export function addSuggestedTask(p, s) {
  const t = { id: newId(), task: s.task, source: s.source, ref: s.key, owner: '', target: '', effort: '', cost: '', status: 'To Do', findings: '', done: false };
  p.lifecycle.su.initiationPlan.push(t);
  return t;
}
export const dismissSuggestion = (p, key) => { if (!p.lifecycle.su.dismissed.includes(key)) p.lifecycle.su.dismissed.push(key); };

// ---- Gates (Directing a Project) -------------------------------------------------

export const gatesOf = (p, key) => p.lifecycle.gates.filter(g => g.gate === key);
export const openGate = (p, key = 'SU') => p.lifecycle.gates.find(g => g.gate === key && !g.decision);
export const lastDecision = (p, key = 'SU') => gatesOf(p, key).filter(g => g.decision).at(-1);

export function submitGate(p, key) {
  const def = GATES[key];
  const { done, total } = def.progress(p);
  movePhase(p, def.awaiting, `Submitted to the ${key} gate with ${done} of ${total} readiness items complete`);
  p.lifecycle.gates.push({ id: newId(), gate: key, submitted: today(), readiness: `${done}/${total}`, decision: '', date: '', approver: '', notes: '' });
}

export function withdrawGate(p, key) {
  const g = openGate(p, key);
  if (g) p.lifecycle.gates = p.lifecycle.gates.filter(x => x !== g);
  movePhase(p, GATES[key].withdrawTo, 'Submission withdrawn');
}

export function decideGate(p, key, { decision, date, approver, notes }) {
  const def = GATES[key];
  const to = def.decisions[decision];
  if (!to) throw new Error('Choose a decision.');
  let g = openGate(p, key);
  if (!g) { g = { id: newId(), gate: key, submitted: '', readiness: '' }; p.lifecycle.gates.push(g); }
  Object.assign(g, { decision, date: date || today(), approver: approver || '', notes: notes || '' });
  movePhase(p, to, `${decision}${approver ? ' by ' + approver : ''}`);
  if (decision === def.approve && def.onApprove) def.onApprove(p);
}

// The SU gate: the board decides whether to authorise initiation.
registerGate('SU', {
  awaiting: PHASES.AWAITING, withdrawTo: PHASES.STARTING_UP, decisions: GATE_DECISIONS,
  approve: 'Approve to Initiate', progress: suProgress, onApprove: p => handOffToInitiation(p)
});

// Kept for the SU screens.
export const submitForGate = p => submitGate(p, 'SU');
export const withdrawSubmission = p => withdrawGate(p, 'SU');
export const recordGateDecision = (p, d) => decideGate(p, 'SU', d);

// On approval, carry the SU work into the project's main records so the
// Initiation stage starts from it. Only fills fields that are still empty.
export function handOffToInitiation(p) {
  const { mandate, su } = p.lifecycle;
  const fill = (obj, key, value) => { if (value && !String(obj[key] ?? '').trim()) obj[key] = value; };
  fill(p, 'description', mandate.problem);
  fill(p, 'lead', su.roles.projectManager);
  fill(p, 'currentStage', 'Initiation stage');
  fill(p.businessCase, 'reasons', su.obc.reasons);
  fill(p.businessCase, 'expectedBenefits', su.obc.benefits);
  fill(p.businessCase, 'costBasis', su.obc.costRange);
  fill(p.businessCase, 'timescale', su.obc.timescale);
  fill(p.businessCase, 'majorRisks', su.obc.risks);
  if (!p.dates.plannedStart) p.dates.plannedStart = today();
}
