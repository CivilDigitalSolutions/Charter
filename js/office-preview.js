// Word and Excel previews, drawn by libraries bundled in /vendor (nothing is
// fetched from the internet). The libraries are only loaded the first time
// you preview such a file.
//
// Safety: each preview is drawn inside an <iframe sandbox="allow-same-origin">.
// Without "allow-scripts", nothing inside the document can run code (not even
// javascript: links), and without "allow-popups" or top navigation it can't
// open windows or move Charter away. Charter draws into the frame itself.
//
// Limits keep huge files from freezing the browser: spreadsheets show at most
// MAX_ROWS rows and MAX_COLS columns per sheet.

const MAX_ROWS = 2000;
const MAX_COLS = 100;

const loaded = {};
function loadScript(src) {
  if (!loaded[src]) {
    loaded[src] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => { delete loaded[src]; reject(new Error(`Couldn't load ${src}`)); };
      document.head.append(s);
    });
  }
  return loaded[src];
}

const WORD_EXT = ['docx', 'docm', 'dotx', 'dotm'];
const SHEET_EXT = ['xlsx', 'xlsm', 'xlsb', 'xls', 'ods', 'csv'];

export function officeKind(name) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (WORD_EXT.includes(ext)) return 'word';
  if (SHEET_EXT.includes(ext)) return 'sheet';
  return null;
}

// A blank, script-free frame ready to draw into.
export function makeFrame(title) {
  const frame = document.createElement('iframe');
  frame.className = 'viewer-frame';
  frame.title = title;
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.srcdoc = '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body></body></html>';
  const ready = new Promise(resolve => frame.addEventListener('load', () => resolve(frame.contentDocument), { once: true }));
  return { frame, ready };
}

function addStyle(doc, css) {
  const style = doc.createElement('style');
  style.textContent = css;
  doc.head.append(style);
}

export async function renderWord(blob, doc) {
  await loadScript('vendor/jszip.min.js');
  await loadScript('vendor/docx-preview.min.js');
  addStyle(doc, 'html,body{margin:0;background:#eef1f5}.docx-wrapper{background:#eef1f5!important;padding:16px!important}a{pointer-events:none}');
  await window.docx.renderAsync(await blob.arrayBuffer(), doc.body, doc.head, {
    className: 'docx',
    inWrapper: true,
    breakPages: true,
    ignoreLastRenderedPageBreak: true,
    useBase64URL: true,      // images as data: URLs, which the page's security policy allows
    renderChanges: false,
    renderComments: false,
    experimental: false
  });
}

// Reads a spreadsheet and returns its sheets as safe HTML tables.
export async function readSheets(blob) {
  await loadScript('vendor/xlsx.core.min.js');
  const XLSX = window.XLSX;
  const wb = XLSX.read(await blob.arrayBuffer(), { type: 'array', sheetRows: MAX_ROWS + 1, cellDates: true, dense: true });
  return wb.SheetNames.map(name => {
    const ws = wb.Sheets[name];
    let note = '';
    if (ws && ws['!ref']) {
      const range = XLSX.utils.decode_range(ws['!ref']);
      if (range.e.r - range.s.r + 1 > MAX_ROWS) { range.e.r = range.s.r + MAX_ROWS - 1; note = `Showing the first ${MAX_ROWS} rows. Save a copy to see the rest.`; }
      if (range.e.c - range.s.c + 1 > MAX_COLS) { range.e.c = range.s.c + MAX_COLS - 1; note = (note ? note + ' ' : '') + `Showing the first ${MAX_COLS} columns.`; }
      ws['!ref'] = XLSX.utils.encode_range(range);
    }
    // sheet_to_html escapes cell text, so cell contents can't become markup.
    const html = ws && ws['!ref'] ? XLSX.utils.sheet_to_html(ws, { header: '', footer: '' }) : '<p class="empty">This sheet is empty.</p>';
    return { name, html, note };
  });
}

export function showSheet(doc, sheet) {
  if (!doc.getElementById('sheetStyle')) {
    const style = doc.createElement('style');
    style.id = 'sheetStyle';
    style.textContent = `
      html,body{margin:0;background:#fff;font:13px "Segoe UI",system-ui,sans-serif;color:#1d2530}
      .note{position:sticky;top:0;left:0;background:#fff7e0;border-bottom:1px solid #f0d58a;padding:6px 10px;font-size:12px}
      .empty{color:#5d6b7e;font-style:italic;padding:12px}
      table{border-collapse:collapse;margin:0}
      td,th{border:1px solid #dde2ea;padding:3px 8px;white-space:nowrap;max-width:420px;overflow:hidden;text-overflow:ellipsis;vertical-align:top}
      tr:first-child td{background:#f4f6f9;font-weight:600;position:sticky;top:0}
      a{pointer-events:none;color:inherit}`;
    doc.head.append(style);
  }
  doc.body.innerHTML = (sheet.note ? `<div class="note"></div>` : '') + sheet.html;
  if (sheet.note) doc.querySelector('.note').textContent = sheet.note;
}
