// Initiating a Project (IP), as data and rules with no DOM.
//
// Plugs into the lifecycle in lifecycle.js through its extension hooks: new
// phases after "Approved (Initiation)", the Gate 2 decision (authorise the
// project), suggested "PID gap" tasks, and its own data block at
// lifecycle.ip. Everything the PID needs that Charter already records (the
// business case, benefits, risk register, stakeholders, stages, milestones and
// tolerances) stays in those records, so nothing is typed twice: the IP
// workspace edits them in place and the PID reads them.

import {
  PHASES, registerPhase, registerTransitions, registerGate, registerExtension, registerSuggester, registerSuggestionFilter,
  movePhase, progressOf, tasksOf, openTasks, phaseOf, stageOf, handOffToInitiation, OBC_FIELDS, CONFIDENCE,
  today, newId, gatesOf
} from './lifecycle.js';
import { riskScore, TOLERANCE_AREAS } from './model.js';

export const IP_PHASES = {
  INITIATING: 'Initiating',
  AWAITING_PID: 'Awaiting Gate 2 (PID Approval)',
  PID_REVISIONS: 'Revisions Requested (PID)',
  AUTHORIZED: 'Authorized (Delivery)'
};
const { INITIATING, AWAITING_PID, PID_REVISIONS, AUTHORIZED } = IP_PHASES;
export const IP_WORK = [PHASES.APPROVED, INITIATING, AWAITING_PID, PID_REVISIONS];

export const GATE2_DECISIONS = {
  'Authorize Delivery': AUTHORIZED,
  'Request PID Revisions': PID_REVISIONS,
  'Cancel / Shelve': PHASES.SHELVED
};

// The full business case parts that carry a confidence flag, and the outline
// business case part each one grows from. They live in project.businessCase.
export const BC_FIELDS = [
  { key: 'reasons', label: 'Reasons', obc: 'reasons', type: 'textarea' },
  { key: 'costBasis', label: 'Costs: basis and breakdown', obc: 'costRange', type: 'textarea' },
  { key: 'expectedBenefits', label: 'Benefits: measurable targets', obc: 'benefits', type: 'textarea' },
  { key: 'timescale', label: 'Timescale', obc: 'timescale', type: 'text' },
  { key: 'majorRisks', label: 'Major risks', obc: 'risks', type: 'textarea' }
];
const BC_FOR_OBC = Object.fromEntries(BC_FIELDS.map(f => [f.obc, f.key]));

export const REVIEW_CADENCE = ['Weekly', 'Fortnightly', 'Monthly', 'At each stage boundary', 'Other'];
export const REPORT_FREQUENCY = ['Weekly', 'Fortnightly', 'Monthly', 'At each stage boundary', 'Other'];
export const CORE_TOLERANCES = ['time', 'cost', 'scope', 'quality'];

const filled = v => v != null && String(v).trim() !== '';
const obj = v => (v && typeof v === 'object' ? v : {});

function newData() {
  return {
    started: '',
    bcMeta: Object.fromEntries(BC_FIELDS.map(f => [f.key, { confidence: '', note: '' }])),
    approaches: {
      risk: { appetite: '', cadence: '', procedure: '' },
      quality: { expectations: '', signoff: '', criteria: [] },     // criteria: { id, criterion, measure, met }
      change: { procedure: '', authority: '', budget: '' },
      comms: { frequency: '', channels: '', notes: '' }
    },
    plan: { summary: '', dependencies: '' },
    risksImported: false
  };
}

function normalise(x) {
  const d = newData();
  x = obj(x);
  const a = obj(x.approaches);
  return {
    ...d, ...x,
    bcMeta: Object.fromEntries(BC_FIELDS.map(f => [f.key, { ...d.bcMeta[f.key], ...obj(obj(x.bcMeta)[f.key]) }])),
    approaches: {
      risk: { ...d.approaches.risk, ...obj(a.risk) },
      quality: { ...d.approaches.quality, ...obj(a.quality), criteria: Array.isArray(obj(a.quality).criteria) ? a.quality.criteria : [] },
      change: { ...d.approaches.change, ...obj(a.change) },
      comms: { ...d.approaches.comms, ...obj(a.comms) }
    },
    plan: { ...d.plan, ...obj(x.plan) },
    risksImported: !!x.risksImported
  };
}

registerExtension({ key: 'ip', newData, normalise });

// ---- Phases, moves and Gate 2 -------------------------------------------------

const IP = 'Initiating a project (IP)';
const DP = 'Directing a project (DP)';
registerPhase(PHASES.APPROVED, { tab: 'initiation', progress: p => pidProgress(p) });
registerPhase(INITIATING, { cls: 'blue', status: 'Initiation', process: IP, stage: 'IP', tab: 'initiation', progress: p => pidProgress(p) });
registerPhase(AWAITING_PID, { cls: 'amber', status: 'Initiation', process: DP, stage: 'IP', tab: 'initiation', progress: p => pidProgress(p) });
registerPhase(PID_REVISIONS, { cls: 'red', status: 'Initiation', process: IP, stage: 'IP', tab: 'initiation', progress: p => pidProgress(p) });
registerPhase(AUTHORIZED, { cls: 'green', status: 'In progress', process: 'Controlling a stage (CS)', stage: 'Delivery', tab: 'overview' });

registerTransitions(PHASES.APPROVED, [INITIATING]);
registerTransitions(INITIATING, [AWAITING_PID, PHASES.SHELVED]);
registerTransitions(PID_REVISIONS, [AWAITING_PID, PHASES.SHELVED]);
// INITIATING here = the submission is withdrawn.
registerTransitions(AWAITING_PID, [AUTHORIZED, PID_REVISIONS, PHASES.SHELVED, INITIATING]);
// A project shelved during initiation can pick up where it left off.
registerTransitions(PHASES.SHELVED, [INITIATING]);

registerGate('IP', {
  awaiting: AWAITING_PID, withdrawTo: INITIATING, decisions: GATE2_DECISIONS,
  approve: 'Authorize Delivery', progress: p => pidProgress(p), onApprove: p => startDelivery(p)
});

export const ipStarted = p => filled(p.lifecycle.ip.started);
export const canResume = p => phaseOf(p) === PHASES.SHELVED && ipStarted(p);

// Approved (Initiation) → Initiating. Carries the SU work across (only into
// empty fields) and the outline confidence flags into the full business case.
export function startInitiation(p, note = 'Initiation started') {
  movePhase(p, INITIATING, note);
  const { ip, su } = p.lifecycle;
  if (!ip.started) ip.started = today();
  handOffToInitiation(p);
  for (const f of BC_FIELDS) {
    const from = su.obcMeta[f.obc] || {};
    const to = ip.bcMeta[f.key];
    if (!to.confidence && from.confidence) to.confidence = from.confidence;
    if (!to.note && from.note) to.note = from.note;
  }
}

// On authorisation: the project moves into its first delivery stage.
export function startDelivery(p) {
  const next = p.stages.slice().sort((a, b) => (a.start || '~').localeCompare(b.start || '~')).find(s => s.status !== 'Complete');
  p.currentStage = next ? next.name : 'Delivery';
}

// Turns each line of the outline "Major risks" into a risk register entry.
export function importObcRisks(p) {
  const lines = (p.lifecycle.su.obc.risks || '').split(/\n+/).map(s => s.replace(/^[\s•*\-–]+/, '').trim()).filter(Boolean);
  for (const title of lines) {
    p.risks.push({ id: newId(), title, category: 'Threat', probability: 'Medium', impact: 'Medium', status: 'Open', raised: today(), owner: '', actions: '', cause: '', effect: '', response: '' });
  }
  p.lifecycle.ip.risksImported = true;
  return lines.length;
}

// ---- PID readiness -------------------------------------------------------------

export const guessItems = p => BC_FIELDS.filter(f => p.lifecycle.ip.bcMeta[f.key].confidence === 'Guess');

export function pidChecklist(p) {
  const bc = p.businessCase;
  const { ip, su } = p.lifecycle;
  const a = ip.approaches;
  const tasks = tasksOf(p);
  const left = openTasks(p).length;
  const guesses = guessItems(p);
  return [
    { id: 'tasks', step: 'tasks', label: tasks.length ? `Initiation tasks finished (${tasks.length - left} of ${tasks.length} done)` : 'Initiation tasks finished', done: left === 0, gap: false },
    { id: 'bc', step: 'business', label: 'Full business case: reasons, one-off cost, benefits and timescale', done: filled(bc.reasons) && filled(bc.expectedCost) && (filled(bc.expectedBenefits) || p.benefits.length > 0) && filled(bc.timescale) },
    { id: 'guess', step: 'business', label: guesses.length ? `Still marked Guess: ${guesses.map(f => f.label).join(', ')}` : 'No business case items still marked Guess', done: !guesses.length, gap: false },
    { id: 'team', step: 'team', label: 'Executive and Project Manager named', done: filled(su.roles.executive) && filled(su.roles.projectManager) },
    { id: 'riskApproach', step: 'risk', label: 'Risk management approach: appetite and review cadence', done: filled(a.risk.appetite) && filled(a.risk.cadence) },
    { id: 'riskRegister', step: 'risk', label: 'Risk register has at least one risk', done: p.risks.length > 0 },
    { id: 'quality', step: 'quality', label: 'Quality approach: expectations, sign-off and acceptance criteria', done: filled(a.quality.expectations) && filled(a.quality.signoff) && a.quality.criteria.length > 0 },
    { id: 'change', step: 'change', label: 'Change control approach: procedure and approval authority', done: filled(a.change.procedure) && filled(a.change.authority) },
    { id: 'comms', step: 'comms', label: 'Communication approach: reporting frequency and stakeholders', done: filled(a.comms.frequency) && p.stakeholders.length > 0 },
    { id: 'plan', step: 'plan', label: 'Project plan has at least one delivery stage', done: p.stages.length > 0 },
    { id: 'tolerances', step: 'controls', label: 'Tolerances set for time, cost, scope and quality', done: CORE_TOLERANCES.every(k => filled(p.tolerances[k])) }
  ];
}
export const pidProgress = p => progressOf(pidChecklist(p));

// Unfinished PID sections become suggested "PID gap" tasks during initiation.
registerSuggester(p => stageOf(p) !== 'IP' ? [] : pidChecklist(p).filter(c => !c.done && c.gap !== false).map(c => ({
  key: `pid:${c.id}`, task: `Complete the PID: ${c.label}`, source: 'PID Gap', why: 'This PID section is not complete yet.'
})));

// Once initiation has started, an outline guess no longer needs a task if the
// full business case now has that part filled in and not marked Guess.
registerSuggestionFilter((p, s) => {
  const m = /^obc:(\w+)$/.exec(s.key);
  if (!m || !ipStarted(p)) return true;
  const k = BC_FOR_OBC[m[1]];
  return !(k && filled(p.businessCase[k]) && p.lifecycle.ip.bcMeta[k].confidence !== 'Guess');
});

// ---- Apply findings to the PID --------------------------------------------------

export const APPLY_TARGETS = [
  ...BC_FIELDS.map(f => ({ key: `bc.${f.key}`, label: `Business case: ${f.label.toLowerCase()}`, path: `businessCase.${f.key}`, conf: f.key, costs: f.key === 'costBasis' })),
  { key: 'bc.options', label: 'Business case: options considered', path: 'businessCase.options' },
  { key: 'bc.investmentAppraisal', label: 'Business case: investment appraisal', path: 'businessCase.investmentAppraisal' },
  { key: 'risk.new', label: 'Risk register: add as a new risk', newRisk: true },
  { key: 'plan.dependencies', label: 'Project plan: dependencies', path: 'lifecycle.ip.plan.dependencies' },
  { key: 'approach.risk', label: 'Risk management approach', path: 'lifecycle.ip.approaches.risk.procedure' },
  { key: 'approach.change', label: 'Change control approach', path: 'lifecycle.ip.approaches.change.procedure' },
  { key: 'approach.comms', label: 'Communication approach: notes', path: 'lifecycle.ip.approaches.comms.notes' }
];

export function defaultTarget(t) {
  const m = /^obc:(\w+)$/.exec(t.ref || '');
  return m && BC_FOR_OBC[m[1]] ? `bc.${BC_FOR_OBC[m[1]]}` : '';
}

export const getPath = (o, path) => path.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
function setPath(o, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((x, k) => (x[k] ??= {}), o)[last] = value;
}

// Writes a task's findings into the chosen part of the PID.
export function applyFindings(p, t, { target, text, verify, oneOff, running, markDone }) {
  const tgt = APPLY_TARGETS.find(x => x.key === target);
  if (!tgt) throw new Error('Choose where the findings go.');
  if (tgt.newRisk) {
    p.risks.push({ id: newId(), title: text.split('\n')[0].slice(0, 200), effect: text, category: 'Threat', probability: 'Medium', impact: 'Medium', status: 'Open', raised: today(), owner: t.owner || '', actions: '', cause: '', response: '' });
  } else {
    setPath(p, tgt.path, text);
  }
  if (tgt.costs) {
    if (filled(oneOff)) p.businessCase.expectedCost = oneOff;
    if (filled(running)) p.businessCase.runningCost = running;
  }
  if (verify && tgt.conf) p.lifecycle.ip.bcMeta[tgt.conf].confidence = 'Verified';
  t.appliedTo = tgt.label;
  if (markDone) { t.status = 'Done'; t.done = true; }
}

// ---- The PID, compiled -------------------------------------------------------------
// One structure feeds the on-screen view, the Markdown export and the JSON
// export, so they always match.

const fmtDate = s => s ? new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const fmtMoney = v => (!filled(v) || isNaN(+v)) ? '' : '£' + (+v).toLocaleString('en-GB', { maximumFractionDigits: 2 });
const cap = s => s[0].toUpperCase() + s.slice(1);

// A section: { title, items: [ { kv: [[label, value, confidence?]] } | { table: { heads, rows, empty } } | { heading } ] }
export function pidSections(p) {
  const { mandate, su, ip, gates } = p.lifecycle;
  const bc = p.businessCase;
  const a = ip.approaches;
  const conf = k => ip.bcMeta[k].confidence;
  const kv = rows => ({ kv: rows });
  const table = (heads, rows, empty = 'None recorded.') => ({ table: { heads, rows, empty } });
  const heading = text => ({ heading: text });
  const byDate = (list, key) => list.slice().sort((x, y) => (x[key] || '~').localeCompare(y[key] || '~'));

  return [
    { title: '1. Project definition', items: [
      kv([['Project', p.name], ['Reference', p.reference], ['Originator', mandate.originator], ['Mandate received', fmtDate(mandate.received)],
        ['Strategic alignment', mandate.alignment], ['Problem statement', mandate.problem],
        ['Scope / description', p.description !== mandate.problem ? p.description : ''],
        ['Project approach', su.approach.type], ['Approach rationale', su.approach.rationale]])] },
    { title: '2. Business case', items: [
      kv([['Reasons', bc.reasons, conf('reasons')], ['Options considered', bc.options],
        ['One-off cost', fmtMoney(bc.expectedCost), conf('costBasis')], ['Running cost (per year)', fmtMoney(bc.runningCost), conf('costBasis')],
        ['Cost basis', bc.costBasis, conf('costBasis')], ['Expected benefits', bc.expectedBenefits, conf('expectedBenefits')],
        ['Timescale', bc.timescale, conf('timescale')], ['Major risks', bc.majorRisks, conf('majorRisks')],
        ['Investment appraisal', bc.investmentAppraisal]]),
      heading('Benefits'),
      table(['Benefit', 'Measure', 'Owner', 'Hours/yr', '£/yr', 'Review'],
        p.benefits.map(b => [b.description, b.measure, b.owner, b.hoursExpected, fmtMoney(b.costExpected), fmtDate(b.reviewDate)]))] },
    { title: '3. Project management team', items: [
      kv([['Executive', su.roles.executive], ['Project Manager', su.roles.projectManager], ['Role notes', su.roles.notes]]),
      table(['Board member', 'Role', 'Responsibilities'], su.board.map(b => [b.name, b.role, b.notes]), 'No other board members recorded.')] },
    { title: '4. Management approaches', items: [
      heading('Risk management'),
      kv([['Risk appetite / tolerance', a.risk.appetite], ['Review cadence', a.risk.cadence], ['Procedure', a.risk.procedure]]),
      heading('Quality management'),
      kv([['Quality expectations', a.quality.expectations], ['Who signs off deliverables', a.quality.signoff]]),
      table(['Acceptance criterion', 'How measured', 'Met'], a.quality.criteria.map(c => [c.criterion, c.measure, c.met ? '✓' : '']), 'No acceptance criteria yet.'),
      heading('Change control'),
      kv([['How changes are requested and logged', a.change.procedure], ['Who can approve changes', a.change.authority], ['Change budget', a.change.budget]]),
      heading('Communication management'),
      kv([['Reporting frequency', a.comms.frequency], ['Channels', a.comms.channels], ['Notes', a.comms.notes]]),
      table(['Stakeholder', 'Role', 'Influence', 'Interest', 'Communication needs'],
        p.stakeholders.map(s => [s.name, s.role, s.influence, s.interest, s.notes]), 'No stakeholders recorded.')] },
    { title: '5. Project plan', items: [
      kv([['Summary', ip.plan.summary], ['Dependencies', ip.plan.dependencies]]),
      table(['Stage', 'Start', 'End', 'Key deliverables'], byDate(p.stages, 'start').map(s => [s.name, fmtDate(s.start), fmtDate(s.end), s.products]), 'No stages yet.'),
      table(['Milestone / deadline', 'Type', 'Due', 'Owner'], byDate(p.deadlines, 'due').map(d => [d.title, d.type, fmtDate(d.due), d.owner]), 'No milestones yet.')] },
    { title: '6. Project controls: tolerances', items: [kv(TOLERANCE_AREAS.map(k => [cap(k), p.tolerances[k]]))] },
    { title: '7. Risk register', items: [
      table(['Risk', 'Probability', 'Impact', 'Score', 'Mitigation', 'Owner', 'Status'],
        p.risks.slice().sort((x, y) => riskScore(y) - riskScore(x)).map(r => [r.title, r.probability, r.impact, String(riskScore(r) || ''), [r.response, r.actions].filter(Boolean).join(': '), r.owner, r.status]))] },
    { title: '8. Lessons', items: [
      table(['Lesson from past projects', 'Source', 'Action / impact'], su.lessons.map(l => [l.title, l.source, l.action]),
        su.lessonsReviewed ? 'Reviewed at start-up: none applied.' : 'None recorded.'),
      table(['Lesson logged on this project', 'Type', 'Recommendation'], byDate(p.lessons, 'date').map(l => [l.lesson, l.type, l.recommendation]), 'None logged yet.')] },
    { title: '9. Initiation tasks and findings', items: [
      table(['Task', 'Source', 'Owner', 'Status', 'Findings / evidence'], tasksOf(p).map(t => [t.task, t.source, t.owner, t.status, t.findings]))] },
    { title: '10. Project board decisions', items: [
      table(['Gate', 'Submitted', 'Decision', 'Date', 'Approver', 'Notes / conditions'],
        gates.map(g => [g.gate === 'IP' ? 'Gate 2 (PID)' : 'Gate 1 (SU)', fmtDate(g.submitted), g.decision || 'Awaiting', fmtDate(g.date), g.approver, g.notes]), 'None yet.')] }
  ];
}

const mdCell = v => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');

export function pidMarkdown(p) {
  const { done, total } = pidProgress(p);
  const out = [`# Project Initiation Documentation: ${p.name}`, '',
    `${[p.reference, `Status: ${phaseOf(p) || p.status}`, `PID readiness ${done}/${total}`, `Prepared ${fmtDate(today())}`].filter(Boolean).join(' · ')}`, ''];
  for (const s of pidSections(p)) {
    out.push(`## ${s.title}`, '');
    for (const it of s.items) {
      if (it.heading) out.push(`### ${it.heading}`, '');
      if (it.kv) {
        for (const [k, v, c] of it.kv) out.push(`- **${k}${c ? ` (${c})` : ''}:** ${filled(v) ? String(v).replace(/\r?\n/g, '\n  ') : '_Not yet provided_'}`);
        out.push('');
      }
      if (it.table) {
        const { heads, rows, empty } = it.table;
        if (!rows.length) out.push(`_${empty}_`, '');
        else out.push(`| ${heads.map(mdCell).join(' | ')} |`, `| ${heads.map(() => '---').join(' | ')} |`, ...rows.map(r => `| ${r.map(mdCell).join(' | ')} |`), '');
      }
    }
  }
  return out.join('\n');
}

export function pidJSON(p) {
  return JSON.stringify({
    format: 'charter-pid', version: 1, exported: new Date().toISOString(),
    project: { id: p.id, name: p.name, reference: p.reference, phase: phaseOf(p), status: p.status },
    readiness: pidProgress(p),
    sections: pidSections(p)
  }, null, 1);
}

export { CONFIDENCE, gatesOf, OBC_FIELDS };
