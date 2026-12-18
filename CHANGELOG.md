# Changelog

The version shown in the bottom-left corner of Charter matches an entry here.

## 1.9.0 (18 Dec 2026)
- **Confidence flags** on the outline business case: mark each part Guess, Estimate or Verified, with an assumption note. Anything that is a Guess or still blank becomes a **suggested task** with one-click **Add to Initiation Stage Plan**. Lessons from past projects and project board conditions are suggested too.
- **Initiating a Project (IP)** workspace, unlocked once the SU gate approves initiation:
  - **Initiation tasks:** the initiation stage plan carries over as a fact-finding tracker (source, owner, target, status, findings). **Apply findings to PID** writes what a task found into the business case, plan, approaches or risk register, and can mark that part Verified.
  - **Full business case**, grown from the outline: one-off and running costs, cost basis, measurable benefits, timescale and risks, each with its confidence.
  - **Management approaches:** risk (appetite, review cadence, risk register, with the outline's risks added in one click), quality (expectations, sign-off, acceptance criteria), change control, and communication (reporting frequency, channels, stakeholders).
  - **Project plan** (stages, milestones, dependencies) and **tolerances**.
  - A compiled **PID**: printable, or exported as Markdown or JSON.
  - **PID readiness** and **Gate 2**: Authorize Delivery, Request PID Revisions or Cancel / Shelve. Authorising moves the project into delivery.
- New statuses: Initiating, Awaiting Gate 2 (PID Approval), Revisions Requested (PID), Authorized (Delivery).
- The dashboard shows each project's lifecycle stage (SU, IP or Delivery), its readiness, and initiation tasks still open.
- The IP workspace edits the project's existing business case, benefits, risks, stakeholders, stages, milestones and tolerances, so nothing is typed twice. Projects from 1.8.0 carry on where they were.

## 1.8.0 (18 Dec 2026)
- **Starting up a Project (SU)**, the PRINCE2 route from idea to the project board's go-ahead:
  - **+ New** now captures a **project mandate**: title, problem statement, originator, date received and strategic alignment. Nothing more until you need it.
  - **Promote to Starting Up** opens a step-by-step **Start-up (SU)** workspace: team and roles (Executive, Project Manager, board members), lessons from past projects (pick them from other projects' lessons logs), outline business case, project approach, and an initiation stage plan with effort and cost totals.
  - A **Project brief** compiled from those steps, printable or saved as PDF.
  - A **readiness checklist**, **Submit for gate decision**, and a **project board review** that records Approve to Initiate, Request Revisions or Reject / Shelve, with date, approver and conditions. Approval moves the project into the Initiation stage and fills in its description, lead and business case reasons where they are still empty.
  - The dashboard and project list show each project's start-up status and progress.
- Existing projects are unchanged. Their Start-up (SU) tab offers to start the workflow.

## 1.7.0 (17 Dec 2026)
- **Word and Excel previews** in the document viewer: Word files show as pages; Excel, CSV and OpenDocument spreadsheets show as tables with a tab per sheet (first 2,000 rows and 100 columns). Previews are drawn by bundled libraries in a locked-down frame, so they work offline and nothing in a file can run code.

## 1.6.0 (17 Dec 2026)
- Attached documents: **View** shows PDFs, images and text files inside Charter (no new tab, nothing downloaded). **Save copy…** saves the original file, with its real name, to a folder you choose.
- Fixed Open also triggering a download, and downloads being cut off part-way, which left `.crdownload` files.

## 1.5.0 (17 Dec 2026)
- The Teams button is now two: **Chat** opens a Teams chat and **Call** starts a Teams voice call with the lead.

## 1.4.0 (17 Dec 2026)
- **Teams** button beside the Lead field: opens a Teams chat with the lead (by email, typed in or found on Team & stakeholders), or opens Teams with their name copied for search.

## 1.3.1 (17 Dec 2026)
- The top bar (New file, Open file, Save, Save as) and the project list stay fixed; only the main area scrolls.

## 1.3.0 (17 Dec 2026)
- Version number shown in the bottom-left corner, with a **Reload** prompt when a new version has downloaded.
- Offline updates always fetch fresh files (older copies could keep running stale code).
- Ctrl+D is caught before Edge can open "add to favourites".

## 1.2.0 (17 Dec 2026)
- **Ctrl+D** starts and stops dictation.

## 1.1.1 (17 Dec 2026)
- Fixed dictation getting stuck in a restart loop that could freeze the browser.

## 1.1.0 (17 Dec 2026)
- Pop-up offering to install Charter as an app, plus PNG app icons.

## 1.0.0 (17 Dec 2026)
- First draft: projects, PRINCE2 registers, project file in OneDrive/SharePoint, attachments, dictation, offline support.
