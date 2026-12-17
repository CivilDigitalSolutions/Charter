# Design note: multi-person editing ("Shared team folder" mode)

**Status:** proposal, not built. Written 17 Dec 2026 against Charter v1.5.0.

## Goal
Let a small team (2–10 people) work on the same Charter projects at the same time, and give other people
a **read-only spreadsheet** of the register. This must stay within Charter's rules:
- no server, no account and no app registration (IT won't approve a Microsoft Entra app registration);
- Charter only reads and writes files through File Explorer (OneDrive or a synced SharePoint library);
- OneDrive does all the syncing.

## Why the current single-file mode can't do this
Charter writes the whole `projects.json` on every save. If two people use the same file:
- whichever save happens last overwrites the other;
- if both save before OneDrive has synced, OneDrive keeps both and renames one (for example
  `projects-LAPTOP123.json`), so that person's changes silently drop out of view;
- Charter's "the file changed elsewhere" check only warns; it can't merge.

Writing an `.xlsx` from the browser has the same problem: a browser can only replace the whole file.
Real Excel co-authoring needs Excel or Microsoft Graph, and Graph needs an app registration.

## Options considered

| Option | Verdict |
|---|---|
| SharePoint List through Microsoft Graph | Best technically: row-level edits, ETags, permissions, version history. **Ruled out**: needs an Entra app registration. |
| Excel workbook through Microsoft Graph | Ruled out (same approval). Also fragile, because people edit the sheet by hand. |
| Live CRDT sync (Yjs/Automerge with a relay server) | Ruled out: needs a server; breaks "no data sent". |
| Power Apps + SharePoint List | Viable, but it's a different tool, not Charter. |
| **File-based "one change file per person" in a shared folder** | **Chosen.** Works within the rules. |

## The design

### Folder layout
```
Charter shared folder (synced SharePoint library or shared OneDrive folder)
├── charter-team.json         ← team settings: format version, members, created date
├── changes-<person>.json     ← one per person; ONLY that person's Charter writes it
├── changes-<person>.json
├── snapshot.json             ← occasional combined copy (compaction), see below
└── Charter-register.xlsx     ← read-only snapshot for viewers
```

**The key rule: no file is ever written by more than one PC** (except the snapshot, see Compaction).
OneDrive therefore never sees two versions of one file, so it never makes a conflict copy, however slow
the sync is.

### Joining
- **Shared team folder → Open** uses `showDirectoryPicker()` (File System Access API, Edge and Chrome),
  and the directory handle is kept in IndexedDB, as today's file handle is.
- The first time, Charter asks for your name. This gives `changes-<slug>.json` and the author name on
  your changes. It's stored per browser in IndexedDB.

### What a change file holds
An append-only list of **operations**, each one small and self-contained:
```json
{
  "format": "charter-changes", "version": 1, "author": "Tom",
  "ops": [
    { "id": "op-uuid", "at": "2026-12-17T15:04:05.123Z", "author": "Tom",
      "kind": "set", "project": "<projectId>", "path": "dates.deadline", "value": "2027-03-31" },
    { "id": "op-uuid", "at": "…", "kind": "upsert", "project": "<projectId>",
      "collection": "updates", "item": { "id": "<itemId>", "date": "…", "summary": "…" } },
    { "id": "op-uuid", "at": "…", "kind": "delete", "project": "<projectId>", "collection": "risks", "itemId": "<itemId>" },
    { "id": "op-uuid", "at": "…", "kind": "createProject", "project": { "...": "full new project" } },
    { "id": "op-uuid", "at": "…", "kind": "deleteProject", "project": "<projectId>" }
  ]
}
```
- `set` is used for project fields (name, status, RAG, dates, business case, tolerances…).
- `upsert` and `delete` are used for register items (updates, risks, issues, meetings, documents…).
  Every item already has a stable `id`.
- Charter keeps local edits as operations and appends them to *your* file using the existing ~2-second
  auto-save.

### Building the current state (merge)
1. Start from `snapshot.json`, or empty if there is none.
2. Read every `changes-*.json` and collect all operations not already in the snapshot.
3. Sort by `at`, then `author`, then `id`, so every PC computes the **same** result.
4. Apply them in order, field by field and item by item. **The last change wins** for the same field or item.
5. A delete wins over an earlier edit and loses to a later one. Deleted items are kept as tombstones
   until compaction, so an out-of-date PC can't bring them back.

This is a simple last-writer-wins approach, applied per field and per item. Two people editing **different**
fields or items never clash, whatever the timing.

### Clashes the team can see
If two operations from **different** authors touch the same field or item within a short window (for
example 2 minutes) and the earlier one gets overwritten, Charter shows a note such as
*"Sarah also changed Deadline at 15:04: hers was 31 Mar, yours is 30 Apr. Keep yours or use hers?"*.
Nothing is lost silently: the overwritten value stays in the change files.

### Noticing other people's changes
- Charter polls the folder every ~5 seconds while the tab is visible. It only compares `lastModified` of
  each `changes-*.json`, which is cheap because the files are local.
- It also checks on tab focus (as today).
- When anything changed, it rebuilds the state and redraws without losing your scroll position, focus or
  the text you're typing (forms being edited are left alone until you save).

### Compaction
Change files only grow, so occasionally Charter tidies them:
- Any member's Charter may write `snapshot.json` containing the merged state plus the IDs of every
  operation it includes.
- To avoid two PCs writing the snapshot at once, it goes to `snapshot-<person>-<timestamp>.json`, and
  the newest valid snapshot wins. Older snapshot files can be deleted after a week.
- Each person trims operations already included in a snapshot from **their own** change file, and only
  from their own.
- Run compaction when a change file passes about 1 MB or 2,000 operations, or weekly.

### Attachments
Attachments embedded as base64 would bloat the change files. In team mode:
- An attached file is written to an `attachments/` subfolder as its own file, named
  `<itemId>-<filename>`, written once and never edited.
- The document entry stores only the relative path.

Links to SharePoint/OneDrive stay as they are.

### Read-only spreadsheet for viewers
- After each save, if the last export is more than ~1 minute old, Charter writes `Charter-register.xlsx`.
  Generate it locally with a small bundled library (no CDN, to keep the CSP).
- It has these sheets: Projects (one row each: name, status, RAG, priority, lead, days open, deadline,
  latest update, savings), Upcoming, Risks, Issues and Benefits.
- To avoid two PCs writing it at once, either only one nominated "publisher" writes it (set in
  `charter-team.json`), or each person writes `Charter-register-<person>.xlsx`. **Preferred: a
  nominated publisher.**
- Viewers get **read-only** permission on the folder (or just that file) through SharePoint's normal
  sharing. Nothing in Charter controls access.

## Expected timing
| Step | Typical |
|---|---|
| Charter writes your change file | ~2 s after you stop typing |
| OneDrive uploads it | 2–15 s, sometimes minutes (busy, paused, battery saver, metered) |
| Colleague's OneDrive downloads it | seconds to a minute; synced SharePoint libraries can take several minutes |
| Colleague's Charter notices | ≤ 5 s (polling) |
| **Total** | **usually 10–60 s; occasionally minutes** |

This is "updates appear shortly", not live co-typing. Because no file has two writers, a slow sync only
delays updates and never loses them.

## Limits to accept
- Not real-time; no live typing together in the same box.
- Same field or item edited by two people within the sync delay: last change wins, with a visible clash note.
- Needs Edge or Chrome on every editing PC (directory access). Firefox and Safari users could only be viewers.
- Everyone must sync the **same** SharePoint library or shared folder, and it must be fully synced
  ("Always keep on this device" helps avoid Files On-Demand delays).
- Clock differences between PCs affect "last change wins" ordering. Windows clocks are normally within a
  second, which is fine at this scale.

## Rough build plan
1. Operations layer: record edits as operations; apply them; deterministic merge plus tests.
2. Team folder mode: directory picker, member name, write your own change file, poll and merge.
3. Clash notes UI.
4. Attachments to the `attachments/` folder in team mode.
5. Compaction.
6. Excel snapshot export (nominated publisher).
7. "Move this file into a team folder" migration from single-file mode.

Single-file mode stays as it is for personal use.
