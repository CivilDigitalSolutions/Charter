// Reading and writing the project file on your own computer.
//
// In Microsoft Edge and Google Chrome the File System Access API lets the app
// keep a handle to a file you chose (for example in your OneDrive or a synced
// SharePoint library) and save back to it directly. The browser asks for your
// permission and the file never leaves your machine through this app; OneDrive
// does any syncing itself.
//
// Other browsers (Firefox, Safari) don't offer that API, so the app falls back
// to "download a copy" for saving and a normal file picker for opening.

export const supportsDirectSave = typeof window.showSaveFilePicker === 'function';

const PICKER_TYPES = [{
  description: 'Charter project file',
  accept: { 'application/json': ['.json'] }
}];

export async function pickNewFile(suggestedName) {
  return window.showSaveFilePicker({ suggestedName, types: PICKER_TYPES, id: 'project-planner' });
}

export async function pickOpenFile() {
  const [handle] = await window.showOpenFilePicker({ types: PICKER_TYPES, multiple: false, id: 'project-planner' });
  const { text, lastModified } = await readHandle(handle);
  return { handle, text, lastModified };
}

export async function readHandle(handle) {
  const file = await handle.getFile();
  return { text: await file.text(), lastModified: file.lastModified };
}

export async function lastModifiedOf(handle) {
  const file = await handle.getFile();
  return file.lastModified;
}

export async function writeHandle(handle, text) {
  const writable = await handle.createWritable();
  await writable.write(text);
  await writable.close();
  return lastModifiedOf(handle);
}

// Checks (and, if `ask` is true, requests) read/write permission. Requesting
// only works straight after a click, so callers pass ask=true from buttons.
export async function hasPermission(handle, ask = false) {
  const opts = { mode: 'readwrite' };
  if (!handle.queryPermission) return true;
  if ((await handle.queryPermission(opts)) === 'granted') return true;
  if (ask && (await handle.requestPermission(opts)) === 'granted') return true;
  return false;
}

export function downloadText(filename, text, type = 'application/json') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// Fallback open: resolves with { name, text } from a plain <input type=file>.
export function fallbackOpen(input) {
  return new Promise((resolve, reject) => {
    input.value = '';
    input.onchange = async () => {
      const file = input.files && input.files[0];
      if (!file) return reject(new Error('No file chosen'));
      resolve({ name: file.name, text: await file.text(), lastModified: file.lastModified });
    };
    input.click();
  });
}

export function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function dataURLToBlob(dataURL) {
  const [head, b64] = dataURL.split(',');
  const mime = (head.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}
