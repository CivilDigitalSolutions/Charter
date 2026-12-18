# Charter


**Live app:** https://civildigitalsolutions.github.io/Charter/
An offline project planner that runs entirely in your browser, with PRINCE2 concepts built in.
It has no server and no account. It never sends your project data anywhere: the page's
Content Security Policy (`connect-src 'none'`) blocks it from making network requests.
The one exception you control is dictation (see below).

## How your data is stored

| Where | What | Why |
|---|---|---|
| **Your project file** (`projects.json`) | All projects, registers and attachments | Your master copy. Keep it in OneDrive or a synced SharePoint folder to open it on another machine. |
| **This browser** (IndexedDB) | A working copy, plus a link to the project file | Nothing is lost if the tab closes before you save. |

- **Edge and Chrome** use the File System Access API. You pick the file once, and changes are then saved
  straight back to it (auto-save about 2 seconds after each change, or press **Ctrl+S**). Next time
  you open the app, it reconnects to the same file after one click to allow access.
- **Firefox and Safari** can't write to files directly. There, **Download file** saves a copy, and you move it into OneDrive yourself.
- **Changes from another computer:** when the app opens (or you return to the tab) it checks whether the
  file has been changed elsewhere, such as by OneDrive syncing an edit from another PC. If this browser has
  no unsaved changes it loads the newer file. If both sides changed, it asks which to keep. It's a single-user
  tool, so don't edit the same file on two machines at the same time.

### OneDrive and SharePoint
The app only sees files through File Explorer, so for a SharePoint document library use **Sync**
or **Add shortcut to My files** in SharePoint. The library then appears as a folder in File Explorer, and you
save `projects.json` there. OneDrive does the uploading; the app never connects to SharePoint.

### Attachments
Each entry in the Documents register can hold:
- **A link:** a SharePoint or OneDrive URL (opens in your browser) or a file path (a **Copy path** button lets you
  paste it into File Explorer, because browsers can't open local paths from a web page). This is best for large or shared documents.
- **An attached copy:** the file is stored inside the project file. It's portable, but it makes the file bigger.
  You get a warning above 5 MB, and 25 MB is the limit.

**Viewing attachments:** PDFs, images, text files, **Word** documents and **Excel** workbooks (also CSV and OpenDocument spreadsheets) open in a viewer inside Charter, so nothing is downloaded. Word and Excel previews come from libraries bundled in [vendor/](vendor/README.md). They work offline, show a simplified layout, and run in a locked-down frame so nothing in a file can run code. Other files (PowerPoint, emails and so on) have **Save copy…**, which saves the original file, with its real name, to a folder you choose.

## Dictation
Every multi-line text box has a 🎤 button. Click it, or press **Ctrl+D** while you're in the box, then speak. Click it or press Ctrl+D again to stop. (While Charter is open, Ctrl+D starts dictation instead of bookmarking the page.) You can say
"new line", "new paragraph", "full stop", "comma", "question mark" or "bullet point".

**Privacy:** where the browser supports **on-device** speech recognition (recent Chrome versions), the app uses it
and no audio leaves your PC. Otherwise the browser's speech service sends audio to Microsoft (Edge) or Google
(Chrome). The app asks once before that happens. An alternative that works in any text box is **Windows voice typing: press Win + H**.

## PRINCE2 features
- **Starting up a project (SU):** every new project starts as a **mandate** (the raw idea). Promote it to **Starting Up** to draft the start-up products step by step (team and roles, lessons from past projects, outline business case, project approach, initiation stage plan), see them compiled into a printable **project brief**, then submit them for a **gate decision**. The project board's decision (approve to initiate, request revisions, or reject / shelve) is recorded with date, approver and conditions. Statuses: Mandate → Starting Up → Awaiting Gate Decision → Approved (Initiation) / Revisions Requested / Shelved. The rules are in `js/lifecycle.js` and the screens in `js/startup.js`, so later stages (such as Initiating a Project and the PID) can be added to the same lifecycle.
- **Initiating a project (IP):** after the board approves initiation, the initiation stage plan becomes a fact-finding tracker. Findings are applied to the PID, and the outline business case grows into the full one, with Guess / Estimate / Verified flags. You set the risk, quality, change control and communication approaches, the project plan and the tolerances. The PID is compiled automatically (print, Markdown or JSON), and **Gate 2** records the board's decision to authorise delivery. Rules are in `js/initiation.js` and screens in `js/initiation-view.js`. They plug into the lifecycle in `js/lifecycle.js` through its `register…` hooks.
- **Business case** (continued business justification): reasons, options, costs, investment appraisal, and a **benefits** register with expected and realised time and cost savings.
- **Tolerances** (manage by exception): time, cost, scope, quality, risk and benefits.
- **Organisation:** stakeholders with PRINCE2 roles (Executive, Senior User, Senior Supplier, Project Manager, Project Assurance and so on).
- **Manage by stages:** management stages, milestones and deadlines, shown on a timeline.
- **Processes:** records where the project is (SU, DP, IP, CS, MP, SB, CP).
- **Registers:** risk register (probability × impact score), issue register (request for change, off-specification, problem/concern), quality register, lessons log, and a daily log (notes).
- **Progress:** progress updates with RAG status and a printable **highlight report** (print, or save as PDF).

The app also tracks meetings (agenda, minutes, decisions, actions), how many days each project has been open, and a dashboard of overdue and upcoming dates across all projects.

## Running it locally
There's no build step; the files are plain HTML, CSS and JavaScript. Serve the folder with any static server, for example:

```
python -m http.server 8000
```

Then open http://localhost:8000. Opening `index.html` directly from disk doesn't work, because browsers block JavaScript modules on `file://` pages.

## Deploying with GitHub Pages
1. Push this folder to the `main` branch of a public GitHub repository.
2. In the repository, go to **Settings → Pages**. Under **Build and deployment**, set **Source: Deploy from a branch**, then **Branch: `main` / (root)**.
3. The app is published at `https://<your-username>.github.io/<repo-name>/`. After the first visit it works offline, and in Edge or Chrome you can install it as an app.

When you change any app file, raise the version number in `js/version.js` and add a line to [CHANGELOG.md](CHANGELOG.md). The number appears in the bottom-left corner of the app, and changing it is what makes browsers download the new files. When an update arrives in the background, the corner shows **New version ready** with a **Reload** button.

Design notes for future features live in [docs/](docs/), for example [multi-person editing](docs/design-team-sharing.md).

Your project file is **never** in the repository. It stays on your own computer or OneDrive.
