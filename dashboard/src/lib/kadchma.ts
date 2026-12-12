import { api } from '../api/client';

export type KadchmaView = 'sent' | 'enrolled' | 'rejected' | 'ready' | 'missing_id';

export interface KadchmaCounts {
  ready: number;
  missingId: number;
  sent: number;
  enrolled: number;
  rejected: number;
}

export interface KadchmaBatch {
  id: string;
  reference: string;
  reason: string;
  people: number;
  createdAt: string;
  createdBy: string;
  enrolled: number;
  rejected: number;
  waiting: number;
}

export interface KadchmaPerson {
  cardCode: string | null;
  phc: string;
  sex: 'female' | 'male';
  age: number;
  agreedAt: string | null;
  reference: string | null;
  batch: string | null;
  sentAt: string | null;
  enroleeId: string | null;
  note: string | null;
  resultAt: string | null;
}

export interface ResultRow {
  reference: string;
  result: string;
  enroleeId?: string;
  note?: string;
}

export interface ResultOutcome {
  reference: string;
  ok: boolean;
  message: string;
  cardCode: string | null;
  result: 'enrolled' | 'rejected' | null;
}

export const fetchKadchmaSummary = () => api<{ counts: KadchmaCounts; batches: KadchmaBatch[] }>('/kadchma/summary');

export const fetchKadchmaPeople = (view: KadchmaView) =>
  api<{ people: KadchmaPerson[] }>(`/kadchma/people?view=${view}`).then((d) => d.people);

export const makeBatch = (reason: string) =>
  api<{ batch: { id: string; reference: string; people: number }; fileName: string; csv: string }>('/kadchma/batches', {
    method: 'POST',
    body: { reason },
  });

export const downloadBatchAgain = (id: string, reason: string) =>
  api<{ fileName: string; csv: string }>(`/kadchma/batches/${id}/download`, { method: 'POST', body: { reason } });

export const recordResults = (rows: ResultRow[], via: 'upload' | 'hand', apply: boolean) =>
  api<{ applied: boolean; recorded: number; outcomes: ResultOutcome[] }>('/kadchma/results', {
    method: 'POST',
    body: { rows, via, apply },
  });

/** Hands a file to the browser. Nothing is kept on the page or in storage. */
export function saveFile(fileName: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A sheet KADCHMA can fill in: one row per person still waiting, with empty result columns. */
export function resultsTemplate(people: KadchmaPerson[]): string {
  const lines = ['reference,result,enrolee_id,note', ...people.filter((p) => p.reference).map((p) => `${p.reference},,,`)];
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/* ---------- Reading KADCHMA's file ---------- */

/** Splits CSV text into rows. Handles quotes, commas or semicolons (Excel in some regions), and CRLF. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const HEADERS: Record<keyof ResultRow, string[]> = {
  reference: ['reference', 'ourdata_reference', 'ref', 'reference_no', 'reference_number'],
  result: ['result', 'status', 'outcome', 'enrolment_status', 'enrollment_status'],
  enroleeId: ['enrolee_id', 'enrollee_id', 'enrolee_number', 'enrollee_number', 'kadchma_id', 'enrolment_id', 'enrollment_id', 'member_id'],
  note: ['note', 'notes', 'reason', 'comment', 'comments', 'remarks'],
};

const tidy = (h: string) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** KADCHMA's rows, matched by column name. Throws a plain message if a needed column is missing. */
export function readResultsFile(text: string): ResultRow[] {
  const [header, ...body] = parseCsv(text);
  if (!header) throw new Error('The file is empty.');
  const names = header.map(tidy);
  const col = (key: keyof ResultRow) => names.findIndex((n) => HEADERS[key].includes(n));
  const at = { reference: col('reference'), result: col('result'), enroleeId: col('enroleeId'), note: col('note') };
  if (at.reference < 0 || at.result < 0) {
    throw new Error('The file needs a "reference" column and a "result" column. Use the results sheet from this page.');
  }
  const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');
  return body
    .map((r) => ({ reference: get(r, at.reference), result: get(r, at.result), enroleeId: get(r, at.enroleeId), note: get(r, at.note) }))
    .filter((r) => r.result); // rows KADCHMA has not answered yet are left for later
}