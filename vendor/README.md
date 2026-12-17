# Third-party libraries

These are bundled with Charter (not loaded from the internet) so previews work offline.
They're only loaded when you preview a Word or Excel file.

| File | Library | Version | Licence | Source |
|---|---|---|---|---|
| `docx-preview.min.js` | docx-preview (docxjs) | 0.4.1 | Apache-2.0 | npm `docx-preview` |
| `jszip.min.js` | JSZip | 3.10.2 | MIT (dual MIT/GPLv3) | npm `jszip` |
| `xlsx.core.min.js` | SheetJS Community Edition | 0.20.3 | Apache-2.0 | https://cdn.sheetjs.com/xlsx-0.20.3/ (the npm copy, 0.18.5, is outdated and lacks security fixes) |

The licence texts are alongside. To update, replace the file, update this table, and add the file to the
offline cache list in `sw.js` if its name changes.
