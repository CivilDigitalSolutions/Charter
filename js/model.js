// The data model: what a project holds, the PRINCE2 registers, and the
// calculations (days open, savings totals, risk scores).

import { newLifecycle, normaliseLifecycle } from './lifecycle.js';

export const FILE_FORMAT = 'project-planner';
export const FILE_VERSION = 1;

export const STATUSES = ['Proposed', 'Starting up', 'Initiation', 'In progress', 'On hold', 'Closing', 'Closed', 'Cancelled'];
export const CLOSED_STATUSES = ['Closed', 'Cancelled'];
export const PRIORITIES = ['Critical', 'High', 'Medium', 'Low'];
export const RAG = ['Green', 'Amber', 'Red'];

// The seven PRINCE2 processes: where in the method the project currently sits.
export const PROCESSES = [
  'Starting up a project (SU)',
  'Directing a project (DP)',
  'Initiating a project (IP)',
  'Controlling a stage (CS)',
  'Managing product delivery (MP)',
  'Managing a stage boundary (SB)',
  'Closing a project (CP)'
];

// PRINCE2 project management team roles, plus general stakeholder roles.
export const ROLES = [
  'Executive', 'Senior User', 'Senior Supplier', 'Project Manager', 'Team Manager',
  'Project Assurance', 'Change Authority', 'Project Support', 'Sponsor', 'Stakeholder', 'Other'
];

export const TOLERANCE_AREAS = ['time', 'cost', 'scope', 'quality', 'risk', 'benefits'];

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
export const todayISO = () => new Date().toISOString().slice(0, 10);

export function newWorkspace() {
  return { format: FILE_FORMAT, version: FILE_VERSION, created: new Date().toISOString(), savedAt: null, projects: [] };
}

export function newProject(name = 'New project') {
  return {
    id: uid(),
    name,
    reference: '',
    status: 'Proposed',
    rag: 'Green',
    priority: 'Medium',
    priorityRationale: '',
    description: '',
    lead: '',
    process: PROCESSES[0],
    currentStage: '',
    dates: { opened: todayISO(), plannedStart: '', plannedEnd: '', deadline: '', closed: '' },
    businessCase: {
      reasons: '', options: '', expectedCost: '', actualCost: '', investmentAppraisal: '',
      // Added for the full business case in initiation (see initiation.js).
      runningCost: '', costBasis: '', expectedBenefits: '', timescale: '', majorRisks: ''
    },
    tolerances: Object.fromEntries(TOLERANCE_AREAS.map(a => [a, ''])),
    benefits: [],
    stakeholders: [],
    stages: [],
    deadlines: [],
    updates: [],
    notes: [],
    meetings: [],
    risks: [],
    issues: [],
    lessons: [],
    quality: [],
    documents: [],
    lifecycle: newLifecycle(),   // PRINCE2 pre-project lifecycle (see lifecycle.js)
    created: new Date().toISOString(),
    modified: new Date().toISOString()
  };
}

// Fill in any fields missing from older files so the app never trips on them.
export function normaliseWorkspace(ws) {
  if (!ws || typeof ws !== 'object' || !Array.isArray(ws.projects)) {
    throw new Error('This file is not a Charter project file.');
  }
  const base = newWorkspace();
  const out = { ...base, ...ws };
  out.projects = ws.projects.map(p => {
    const d = newProject(p.name);
    return {
      ...d, ...p,
      dates: { ...d.dates, ...(p.dates || {}) },
      businessCase: { ...d.businessCase, ...(p.businessCase || {}) },
      tolerances: { ...d.tolerances, ...(p.tolerances || {}) },
      lifecycle: normaliseLifecycle(p.lifecycle),
      ...Object.fromEntries(Object.keys(COLLECTIONS).map(k => [k, Array.isArray(p[k]) ? p[k] : []]))
    };
  });
  return out;
}

// ---- Calculations ---------------------------------------------------------

const DAY = 86400000;
const parse = s => (s ? new Date(s + 'T00:00:00') : null);

export function daysBetween(a, b) {
  return Math.round((parse(b) - parse(a)) / DAY);
}

// How long the project has been open: from the opened date to the closed date
// if it has one, otherwise to today.
export function daysOpen(p) {
  if (!p.dates.opened) return null;
  const end = (CLOSED_STATUSES.includes(p.status) && p.dates.closed) ? p.dates.closed : todayISO();
  return Math.max(0, daysBetween(p.dates.opened, end));
}

export function formatDuration(days) {
  if (days == null) return '—';
  if (days < 60) return `${days} day${days === 1 ? '' : 's'}`;
  const months = days / 30.44;
  if (months < 24) return `${days} days (≈${months.toFixed(1)} months)`;
  return `${days} days (≈${(days / 365.25).toFixed(1)} years)`;
}

export function daysUntil(dateStr) {
  if (!dateStr) return null;
  return daysBetween(todayISO(), dateStr);
}

export function isOpen(p) { return !CLOSED_STATUSES.includes(p.status); }

const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

export function savingsTotals(p) {
  const t = { hoursExpected: 0, hoursRealised: 0, costExpected: 0, costRealised: 0 };
  for (const b of p.benefits) {
    t.hoursExpected += num(b.hoursExpected);
    t.hoursRealised += num(b.hoursRealised);
    t.costExpected += num(b.costExpected);
    t.costRealised += num(b.costRealised);
  }
  return t;
}

const LEVEL = { 'Very low': 1, Low: 2, Medium: 3, High: 4, 'Very high': 5 };
export function riskScore(r) { return (LEVEL[r.probability] || 0) * (LEVEL[r.impact] || 0); }
export function riskBand(score) { return score >= 15 ? 'red' : score >= 8 ? 'amber' : score > 0 ? 'green' : 'grey'; }

// Everything with a date that's coming up or overdue, across a project.
export function upcomingItems(p) {
  const items = [];
  if (p.dates.deadline) items.push({ date: p.dates.deadline, label: 'Project deadline', kind: 'Deadline' });
  if (p.dates.plannedEnd) items.push({ date: p.dates.plannedEnd, label: 'Planned end', kind: 'Plan' });
  for (const d of p.deadlines) if (!d.done) items.push({ date: d.due, label: d.title, kind: d.type || 'Deadline' });
  for (const s of p.stages) if (s.end && s.status !== 'Complete') items.push({ date: s.end, label: `Stage end: ${s.name}`, kind: 'Stage' });
  for (const m of p.meetings) if (m.date && m.date >= todayISO()) items.push({ date: m.date, label: m.title, kind: 'Meeting' });
  for (const i of p.issues) if (i.due && i.status !== 'Closed') items.push({ date: i.due, label: `Issue: ${i.title}`, kind: 'Issue' });
  return items.filter(i => i.date).sort((a, b) => a.date.localeCompare(b.date));
}

// ---- Registers / lists ----------------------------------------------------
// Each list in a project is described by its fields; the app builds the
// tables and the add/edit forms from these descriptions.

const levels = ['Very low', 'Low', 'Medium', 'High', 'Very high'];

export const COLLECTIONS = {
  updates: {
    title: 'Progress updates', singular: 'progress update', sort: 'date', desc: true,
    help: 'Regular checkpoint and highlight information: what was done, what is next, and the overall RAG status.',
    fields: [
      { key: 'date', label: 'Date', type: 'date', default: todayISO, list: true },
      { key: 'author', label: 'Author', type: 'text', list: true },
      { key: 'rag', label: 'RAG status', type: 'select', options: RAG, default: () => 'Green', list: true, badge: true },
      { key: 'summary', label: 'Summary', type: 'textarea', required: true, list: true, wide: true },
      { key: 'done', label: 'Work completed this period', type: 'textarea', wide: true },
      { key: 'next', label: 'Work planned for next period', type: 'textarea', wide: true },
      { key: 'percent', label: '% complete', type: 'number', min: 0, max: 100, list: true }
    ]
  },
  notes: {
    title: 'Notes & daily log', singular: 'note', sort: 'date', desc: true,
    help: 'The PRINCE2 daily log: informal notes, observations, and things to remember.',
    fields: [
      { key: 'date', label: 'Date', type: 'date', default: todayISO, list: true },
      { key: 'text', label: 'Note', type: 'textarea', required: true, list: true, wide: true },
      { key: 'tags', label: 'Tags', type: 'text', list: true, hint: 'Comma-separated, e.g. finance, decision' }
    ]
  },
  stakeholders: {
    title: 'Stakeholders & project team', singular: 'stakeholder', sort: 'name',
    help: 'Who is involved. Use the PRINCE2 roles for the project board and team (Executive, Senior User, Senior Supplier and so on).',
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true, list: true },
      { key: 'role', label: 'Role', type: 'select', options: ROLES, list: true },
      { key: 'organisation', label: 'Team / organisation', type: 'text', list: true },
      { key: 'email', label: 'Email', type: 'text', list: true },
      { key: 'phone', label: 'Phone', type: 'text' },
      { key: 'influence', label: 'Influence', type: 'select', options: ['High', 'Medium', 'Low'], list: true },
      { key: 'interest', label: 'Interest', type: 'select', options: ['High', 'Medium', 'Low'], list: true },
      { key: 'notes', label: 'Notes / communication needs', type: 'textarea', wide: true }
    ]
  },
  benefits: {
    title: 'Benefits & savings', singular: 'benefit', sort: 'description',
    help: 'Expected and realised benefits. Time and cost savings are totalled on the overview.',
    fields: [
      { key: 'description', label: 'Benefit', type: 'text', required: true, list: true, wide: true },
      { key: 'category', label: 'Type', type: 'select', options: ['Time saving', 'Cost saving', 'Quality', 'Compliance', 'Customer / staff experience', 'Other'], list: true },
      { key: 'measure', label: 'How it will be measured', type: 'text', wide: true },
      { key: 'owner', label: 'Benefit owner', type: 'text', list: true },
      { key: 'hoursExpected', label: 'Time saved – expected (hours/yr)', type: 'number', list: true },
      { key: 'hoursRealised', label: 'Time saved – realised (hours/yr)', type: 'number', list: true },
      { key: 'costExpected', label: 'Cost saved – expected (£/yr)', type: 'number', list: true, money: true },
      { key: 'costRealised', label: 'Cost saved – realised (£/yr)', type: 'number', list: true, money: true },
      { key: 'reviewDate', label: 'Benefit review date', type: 'date', list: true },
      { key: 'status', label: 'Status', type: 'select', options: ['Expected', 'Partly realised', 'Realised', 'Not realised'], list: true }
    ]
  },
  stages: {
    title: 'Management stages', singular: 'stage', sort: 'start',
    help: 'PRINCE2 manages by stages. Each stage ends with a stage boundary where the board decides whether to continue.',
    fields: [
      { key: 'name', label: 'Stage name', type: 'text', required: true, list: true },
      { key: 'start', label: 'Start', type: 'date', list: true },
      { key: 'end', label: 'End', type: 'date', list: true },
      { key: 'status', label: 'Status', type: 'select', options: ['Planned', 'In progress', 'Complete'], list: true },
      { key: 'products', label: 'Products / deliverables in this stage', type: 'textarea', wide: true },
      { key: 'notes', label: 'Notes / stage boundary decision', type: 'textarea', wide: true }
    ]
  },
  deadlines: {
    title: 'Milestones & deadlines', singular: 'deadline', sort: 'due',
    fields: [
      { key: 'title', label: 'What', type: 'text', required: true, list: true, wide: true },
      { key: 'type', label: 'Type', type: 'select', options: ['Deadline', 'Milestone', 'Task', 'Review'], list: true },
      { key: 'due', label: 'Due', type: 'date', required: true, list: true, due: true },
      { key: 'owner', label: 'Owner', type: 'text', list: true },
      { key: 'done', label: 'Done', type: 'checkbox', list: true },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true }
    ]
  },
  meetings: {
    title: 'Meetings', singular: 'meeting', sort: 'date', desc: true,
    fields: [
      { key: 'title', label: 'Meeting', type: 'text', required: true, list: true },
      { key: 'type', label: 'Type', type: 'select', options: ['Project board', 'Checkpoint', 'Stage review', 'Stakeholder', 'Workshop', 'Other'], list: true },
      { key: 'date', label: 'Date', type: 'date', default: todayISO, list: true },
      { key: 'time', label: 'Time', type: 'time', list: true },
      { key: 'location', label: 'Location / link', type: 'text' },
      { key: 'attendees', label: 'Attendees', type: 'textarea', wide: true },
      { key: 'agenda', label: 'Agenda', type: 'textarea', wide: true },
      { key: 'minutes', label: 'Notes / minutes', type: 'textarea', wide: true },
      { key: 'decisions', label: 'Decisions', type: 'textarea', wide: true },
      { key: 'actions', label: 'Actions (who / what / when)', type: 'textarea', wide: true }
    ]
  },
  risks: {
    title: 'Risk register', singular: 'risk', sort: 'score', desc: true,
    help: 'Uncertain events that would affect the objectives. Score = probability × impact (1–25).',
    fields: [
      { key: 'title', label: 'Risk', type: 'text', required: true, list: true, wide: true },
      { key: 'cause', label: 'Cause', type: 'textarea' },
      { key: 'effect', label: 'Effect', type: 'textarea' },
      { key: 'category', label: 'Type', type: 'select', options: ['Threat', 'Opportunity'], list: true },
      { key: 'probability', label: 'Probability', type: 'select', options: levels, default: () => 'Medium', list: true },
      { key: 'impact', label: 'Impact', type: 'select', options: levels, default: () => 'Medium', list: true },
      { key: 'response', label: 'Response', type: 'select', options: ['Avoid', 'Reduce', 'Fallback', 'Transfer', 'Share', 'Accept', 'Exploit', 'Enhance'], list: true },
      { key: 'actions', label: 'Response actions', type: 'textarea', wide: true },
      { key: 'owner', label: 'Risk owner', type: 'text', list: true },
      { key: 'raised', label: 'Date raised', type: 'date', default: todayISO },
      { key: 'status', label: 'Status', type: 'select', options: ['Open', 'Closed'], list: true }
    ]
  },
  issues: {
    title: 'Issue register', singular: 'issue', sort: 'raised', desc: true,
    help: 'PRINCE2 issues are requests for change, off-specifications, or problems/concerns.',
    fields: [
      { key: 'title', label: 'Issue', type: 'text', required: true, list: true, wide: true },
      { key: 'type', label: 'Type', type: 'select', options: ['Request for change', 'Off-specification', 'Problem / concern'], list: true },
      { key: 'priority', label: 'Priority', type: 'select', options: PRIORITIES, default: () => 'Medium', list: true },
      { key: 'severity', label: 'Severity', type: 'select', options: ['Project board', 'Project manager', 'Team'], hint: 'Who has authority to deal with it' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      { key: 'raisedBy', label: 'Raised by', type: 'text' },
      { key: 'owner', label: 'Owner', type: 'text', list: true },
      { key: 'raised', label: 'Date raised', type: 'date', default: todayISO, list: true },
      { key: 'due', label: 'Target date', type: 'date', list: true, due: true },
      { key: 'status', label: 'Status', type: 'select', options: ['Open', 'Being assessed', 'Approved', 'Rejected', 'Deferred', 'Closed'], list: true },
      { key: 'resolution', label: 'Decision / resolution', type: 'textarea', wide: true }
    ]
  },
  lessons: {
    title: 'Lessons log', singular: 'lesson', sort: 'date', desc: true,
    help: 'PRINCE2 principle: learn from experience. Record what went well or badly so the next project benefits.',
    fields: [
      { key: 'date', label: 'Date', type: 'date', default: todayISO, list: true },
      { key: 'type', label: 'Type', type: 'select', options: ['Went well', 'Went badly', 'Observation'], list: true },
      { key: 'lesson', label: 'Lesson', type: 'textarea', required: true, list: true, wide: true },
      { key: 'recommendation', label: 'Recommendation', type: 'textarea', list: true, wide: true },
      { key: 'loggedBy', label: 'Logged by', type: 'text' }
    ]
  },
  quality: {
    title: 'Quality register', singular: 'quality check', sort: 'planned',
    help: 'Products (deliverables) and the quality checks they must pass before approval.',
    fields: [
      { key: 'product', label: 'Product / deliverable', type: 'text', required: true, list: true },
      { key: 'criteria', label: 'Quality criteria', type: 'textarea', wide: true },
      { key: 'method', label: 'Check method', type: 'select', options: ['Review', 'Test', 'Inspection', 'Sign-off', 'Other'], list: true },
      { key: 'reviewer', label: 'Reviewer', type: 'text', list: true },
      { key: 'approver', label: 'Approver', type: 'text', list: true },
      { key: 'planned', label: 'Planned date', type: 'date', list: true },
      { key: 'actual', label: 'Actual date', type: 'date' },
      { key: 'result', label: 'Result', type: 'select', options: ['Pending', 'Pass', 'Fail', 'Pass with actions'], list: true }
    ]
  },
  documents: {
    title: 'Documents', singular: 'document', sort: 'date', desc: true,
    help: 'Log every document. Link to where it lives (a SharePoint/OneDrive link or a file path) and/or attach a copy inside the project file.',
    fields: [
      { key: 'title', label: 'Document', type: 'text', required: true, list: true, wide: true },
      { key: 'docType', label: 'Type', type: 'select', options: ['Project brief', 'Business case', 'Project initiation documentation (PID)', 'Plan', 'Highlight report', 'End stage report', 'End project report', 'Specification', 'Contract', 'Minutes', 'Correspondence', 'Other'], list: true },
      { key: 'version', label: 'Version', type: 'text', list: true },
      { key: 'status', label: 'Status', type: 'select', options: ['Draft', 'For review', 'Approved', 'Superseded'], list: true },
      { key: 'owner', label: 'Owner', type: 'text', list: true },
      { key: 'date', label: 'Date', type: 'date', default: todayISO, list: true },
      { key: 'link', label: 'Link or location', type: 'link', list: true, wide: true, hint: 'Paste a SharePoint/OneDrive link (opens in your browser) or a file path to copy into File Explorer.' },
      { key: 'attachment', label: 'Attached copy', type: 'file', list: true, wide: true },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true }
    ]
  }
};
