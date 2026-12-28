import { api, describeError } from './api.js';

/** Saves a file from the API. `fallback` names it when the server does not. */
export async function download(path, fallback) {
  let response;
  try {
    response = await api.get(path, { responseType: 'blob' });
  } catch (error) {
    // The error arrives as a file too. Turn it back into the message people should see.
    if (error.response?.data instanceof Blob) error.response.data = JSON.parse(await error.response.data.text().catch(() => '{}') || '{}');
    throw error;
  }
  const name = /filename="([^"]+)"/.exec(response.headers['content-disposition'] ?? '')?.[1] ?? fallback;
  const url = URL.createObjectURL(response.data);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
export const downloadProblem = (error) => describeError(error).message;

/** Reads CSV text into rows of cells: quotes, commas and line breaks inside quotes, and ; or tab as separator. */
export function parseCsv(source) {
  const text = source.replace(/^\uFEFF/, '');
  const firstLine = text.slice(0, text.search(/[\r\n]|$/));
  const separator = [',', ';', '\t'].reduce((best, s) => (firstLine.split(s).length > firstLine.split(best).length ? s : best), ',');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const endCell = () => {
    row.push(cell.trim());
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (c === '"' && cell.trim() === '') {
      cell = '';
      quoted = true;
    } else if (c === separator) endCell();
    else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  endRow();
  return rows;
}
