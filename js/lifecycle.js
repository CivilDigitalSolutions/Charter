// The PRINCE2 pre-project lifecycle: from a raw idea (the project mandate),
// through Starting up a Project (SU), to the project board's decision to
// authorise initiation.
//
// This module is pure data and rules, with no DOM. Each phase says which
// overall project status and PRINCE2 process it maps to, and TRANSITIONS says
// which moves are allowed. The next stage (Initiating a Project / PID) plugs in
// by adding its own phases with registerPhase() and registerTransitions(),
// starting from APPROVED.

export const PHASES = {
  NONE: '',                                  // projects created before the SU workflow existed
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

// For each phase: badge colour, and the overall status / PRINCE2 process the
// project is moved to on entering it (null = leave as it is).
export const PHASE_INFO = {
  [PHASES.NONE]: { cls: 'grey', status: null, process: null },
  [PHASES.MANDATE]: { cls: 'grey', status: 'Proposed', process: SU },
  [PHASES.STARTING_UP]: { cls: 'blue', status: 'Starting up', process: SU },
  [PHASES.AWAITING]: { cls: 'amber', status: 'Starting up', process: DP },
  [PHASES.REVISIONS]: { cls: 'red', status: 'Starting up', process: SU },
  [PHASES.APPROVED]: { cls: 'green', status: 'Initiation', process: IP },
  [PHASES.SHELVED]: { cls: 'grey', status: 'On hold', process: null }
};

const TRANSITIONS = {
  [PHASES.NONE]: [PHASES.MANDATE, PHASES.STARTING_UP],
  [PHASES.MANDATE]: [PHASES.STARTING_UP, PHASES.SHELVED],
  [PHASES.STARTING_UP]: [PHASES.AWAITING, PHASES.SHELVED],
  [PHASES.REVISIONS]: [PHASES.AWAITING, PHASES.SHELVED],
  // Starting Up here = the project manager withdraws the submission.
  [PHASES.AWAITING]: [PHASES.APPROVED, PHASES.REVISIONS, PHASES.SHELVED, PHASES.STARTING_UP],
  [PHASES.APPROVED]: [],
  [PHASES.SHELVED]: [PHASES.MANDATE]
};

// Phases in which the SU workspace is the project's main view.
export const PRE_PROJECT = [PHASES.MANDATE, PHASES.STARTING_UP, PHASES.AWAITING, PHASES.REVISIONS];
// Phases in which the SU artifacts are being drafted (counted on the dashboard).
export const DRAFTING = [PHASES.STARTING_UP, PHASES.REVISIONS];

// Extension points for later stages (e.g. Initiating a Project).
export function registerPhase(name, info) { PHASE_INFO[name] = info; TRANSITIONS[name] ??= []; }
export function registerTransitions(from, tos) { (TRANSITIONS[from] ??= []).push(...tos.filter(t => !TRANSITIONS[from].includes(t))); }

export const STRATEGIC_ALIGNMENT = [
  'Growth', 'Efficiency / cost saving', 'Compliance / regulatory', 'Customer / service improvement',
  'Digital / technology', 'People / culture', 'Sustainability', 'Business as usual', 'Other'
];
export const APPROACHES = ['Build (in-house)', 'Buy (off the shelf)', 'Hybrid (buy and adapt)', 'Agile', 'Waterfall', 'Other'];
export const BOARD_ROLES = ['Senior User', 'Senior Supplier', 'Project Assurance', 'Change Authority', 'Project Support', 'Other'];

export const GATE_DECISIONS = {
  'Approve to Initiate': PHASES.APPROVED,
  'Request Revisions': PHASES.REVISIONS,
  'Reject / Shelve': PHASES.SHELVED
};

const today = () => new Date().toISOString().slice(0, 10);
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

export function newLifecycle(phase = PHASES.NONE) {
  return {
    phase,
    mandate: { problem: '', originator: '', received: '', alignment: '' },
    su: {
      roles: { executive: '', projectManager: '', notes: '' },
      board: [],                      // { id, name, role, notes }
      lessons: [],                    // { id, title, source, action }
      lessonsReviewed: false,         // "we looked and found nothing relevant"
      obc: { reasons: '', benefits: '', costRange: '', timescale: '', risks: '' },
      approach: { type: '', rationale: '' },
      initiationPlan: []              // { id, task, owner, target, effort, cost, done }
    },
    gates: [],                        // { id, gate, submitted, readiness, decision, date, approver, notes }
    history: []                       // { at, from, to, note }
  };
}

// Fill in anything missing (older files, or files from older versions).
export function normaliseLifecycle(l) {
  const d = newLifecycle();
  if (!l || typeof l !== 'object') return d;
  const su = l.su || {};
  const arr = v => (Array.isArray(v) ? v : []);
  return {
    ...d, ...l,
    phase: typeof l.phase === 'string' ? l.phase : '',
    mandate: { ...d.mandate, ...(l.mandate || {}) },
    su: {
      ...d.su, ...su,
      roles: { ...d.su.roles, ...(su.roles || {}) },
      obc: { ...d.su.obc, ...(su.obc || {}) },
      approach: { ...d.su.approach, ...(su.approach || {}) },
      board: arr(su.board), lessons: arr(su.lessons), initiationPlan: arr(su.initiationPlan),
      lessonsReviewed: !!su.lessonsReviewed
    },
    gates: arr(l.gates),
    history: arr(l.history)
  };
}

export const phaseOf = p => (p.lifecycle && p.lifecycle.phase) || PHASES.NONE;
export const canMove = (p, to) => (TRANSITIONS[phaseOf(p)] || []).includes(to);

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

// ---- Readiness ------------------------------------------------------------
// What the project board expects to see before it decides. `step` is the SU
// workspace step where the item is filled in.

const filled = v => typeof v === 'string' ? v.trim() !== '' : v != null && v !== false;

export function suChecklist(p) {
  const { mandate, su } = p.lifecycle;
  const obcParts = ['reasons', 'benefits', 'costRange', 'timescale', 'risks'];
  const obcDone = obcParts.filter(k => filled(su.obc[k])).length;
  return [
    { step: 'mandate', label: 'Mandate: problem statement and originator', done: filled(mandate.problem) && filled(mandate.originator) },
    { step: 'roles', label: 'Executive appointed', done: filled(su.roles.executive) },
    { step: 'roles', label: 'Project Manager appointed', done: filled(su.roles.projectManager) },
    { step: 'lessons', label: 'Lessons from past projects reviewed', done: su.lessons.length > 0 || su.lessonsReviewed },
    { step: 'business', label: `Outline business case (${obcDone} of ${obcParts.length} parts)`, done: obcDone === obcParts.length },
    { step: 'approach', label: 'Project approach chosen, with rationale', done: filled(su.approach.type) && filled(su.approach.rationale) },
    { step: 'plan', label: 'Initiation stage plan has at least one task', done: su.initiationPlan.length > 0 }
  ];
}

export function suProgress(p) {
  const list = suChecklist(p);
  const done = list.filter(c => c.done).length;
  return { done, total: list.length, pct: Math.round((done / list.length) * 100) };
}

export function stepDone(p, step) {
  const items = suChecklist(p).filter(c => c.step === step);
  return items.length ? items.every(c => c.done) : null;
}

// ---- Gate (Directing a Project: authorise initiation) ----------------------

export const openGate = p => p.lifecycle.gates.find(g => !g.decision);

export function submitForGate(p) {
  const { done, total } = suProgress(p);
  movePhase(p, PHASES.AWAITING, `Submitted with ${done} of ${total} readiness items complete`);
  p.lifecycle.gates.push({ id: newId(), gate: 'SU', submitted: today(), readiness: `${done}/${total}`, decision: '', date: '', approver: '', notes: '' });
}

export function withdrawSubmission(p) {
  const g = openGate(p);
  if (g) p.lifecycle.gates = p.lifecycle.gates.filter(x => x !== g);
  movePhase(p, PHASES.STARTING_UP, 'Submission withdrawn');
}

export function recordGateDecision(p, { decision, date, approver, notes }) {
  const to = GATE_DECISIONS[decision];
  if (!to) throw new Error('Choose a decision.');
  const g = openGate(p) || (p.lifecycle.gates.push({ id: newId(), gate: 'SU', submitted: '', readiness: '' }), p.lifecycle.gates.at(-1));
  Object.assign(g, { decision, date: date || today(), approver: approver || '', notes: notes || '' });
  movePhase(p, to, `${decision}${approver ? ' by ' + approver : ''}`);
  if (to === PHASES.APPROVED) handOffToInitiation(p);
}

// On approval, carry the SU work into the project's main records so the
// Initiation stage starts from it. Only fills fields that are still empty.
export function handOffToInitiation(p) {
  const { mandate, su } = p.lifecycle;
  const fill = (obj, key, value) => { if (value && !(obj[key] || '').trim()) obj[key] = value; };
  fill(p, 'description', mandate.problem);
  fill(p, 'lead', su.roles.projectManager);
  fill(p, 'currentStage', 'Initiation stage');
  fill(p.businessCase, 'reasons', su.obc.reasons);
  if (!p.dates.plannedStart) p.dates.plannedStart = today();
}
