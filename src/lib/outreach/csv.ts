/**
 * Reads the responses of a Google Form, exported as CSV from its responses
 * sheet (File > Download > Comma-separated values) or copied straight out of
 * the sheet (tab-separated), into contacts the admin console can email.
 *
 * Pure functions: they run in the browser for the preview and again on the
 * server before anything is saved.
 */

export interface FormContactRow {
  email: string;
  name: string | null;
  form: string | null;
  submitted_at: string | null; // ISO
  answers: Record<string, string>;
}

export interface ParsedImport {
  rows: FormContactRow[];
  emailColumn: string | null;
  nameColumns: string[];
  skipped: number; // rows without a usable email
  duplicates: number; // repeated emails folded into one row (latest answer wins)
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const MAX_IMPORT_ROWS = 2000;
// Kept well under the database's 16 KB limit on a contact's answers.
export const MAX_ANSWER = 300;
export const MAX_ANSWERS = 30;
const MAX_ANSWER_BYTES = 12_000;
const utf8 = new TextEncoder();
const byteLength = (v: string) => utf8.encode(JSON.stringify(v)).length;

/** Adds answers in order until the count or total size limit is reached (sizes in UTF-8 bytes, as the database counts them). */
export function capAnswers(entries: Iterable<[string, string]>): Record<string, string> {
  const out: Record<string, string> = {};
  let bytes = 2;
  for (const [rawK, rawV] of entries) {
    const k = rawK.trim().slice(0, 120);
    const v = rawV.trim().slice(0, MAX_ANSWER);
    if (!k || !v || k in out) continue;
    if (Object.keys(out).length >= MAX_ANSWERS) break;
    const size = byteLength(k) + byteLength(v) + 2;
    if (bytes + size > MAX_ANSWER_BYTES) break;
    out[k] = v;
    bytes += size;
  }
  return out;
}

/** RFC 4180 CSV (quotes, doubled quotes, newlines inside quotes), or tab-separated if the first line has a tab. */
export function parseDelimited(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  // Text copied out of Google Sheets is tab-separated; a CSV export never has a tab in its header row.
  const sep = firstLine.includes("\t") ? "\t" : ",";
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((c) => c.trim() !== "")) out.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) out.push(row);
  return out;
}

const norm = (h: string) => h.trim().toLowerCase().replace(/\s+/g, " ");

/** The column holding each person's email: Google's own "Email Address" first, then any header naming email, then the column whose values look most like emails. */
function findEmailColumn(headers: string[], body: string[][]): number {
  const n = headers.map(norm);
  const exact = n.findIndex((h) => h === "email address" || h === "email");
  if (exact >= 0) return exact;
  // Prefer a parent's or contact email over a student's when both are asked.
  const named = n.map((h, i) => ({ h, i })).filter(({ h }) => /e-?mail/.test(h));
  const parent = named.find(({ h }) => /parent|guardian|contact/.test(h));
  if (parent) return parent.i;
  if (named.length) return named[0].i;
  let best = -1;
  let bestHits = 0;
  headers.forEach((_, i) => {
    const hits = body.filter((r) => EMAIL_RE.test((r[i] ?? "").trim())).length;
    if (hits > bestHits) {
      best = i;
      bestHits = hits;
    }
  });
  return bestHits > 0 ? best : -1;
}

function findNameColumns(headers: string[], emailCol: number): number[] {
  const n = headers.map(norm);
  const pick = (re: RegExp) => n.findIndex((h, i) => i !== emailCol && re.test(h));
  const full = pick(/^(full name|name|your name|parent( or guardian)? name|guardian name|student name)$/);
  if (full >= 0) return [full];
  const first = pick(/first name/);
  const last = pick(/last name|surname/);
  if (first >= 0) return last >= 0 ? [first, last] : [first];
  const any = pick(/\bname\b/);
  return any >= 0 ? [any] : [];
}

function toIso(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  // Google Sheets' US export: 12/15/2026 14:03:22
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  const d = us
    ? new Date(Number(us[3]), Number(us[1]) - 1, Number(us[2]), Number(us[4] ?? 0), Number(us[5] ?? 0), Number(us[6] ?? 0))
    : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Turns pasted or uploaded form responses into contacts. The first row must be the questions (headers). */
export function parseFormResponses(text: string, formName?: string | null): ParsedImport {
  const table = parseDelimited(text);
  if (table.length < 2) return { rows: [], emailColumn: null, nameColumns: [], skipped: 0, duplicates: 0 };
  const headers = table[0].map((h, i) => h.trim() || `Column ${i + 1}`);
  const body = table.slice(1);
  const emailCol = findEmailColumn(headers, body);
  if (emailCol < 0) return { rows: [], emailColumn: null, nameColumns: [], skipped: body.length, duplicates: 0 };
  const nameCols = findNameColumns(headers, emailCol);
  const tsCol = headers.map(norm).findIndex((h) => h === "timestamp" || h === "submitted at");
  const form = formName?.trim() ? formName.trim().slice(0, 120) : null;

  const byEmail = new Map<string, FormContactRow>();
  let skipped = 0;
  let duplicates = 0;
  for (const r of body) {
    const email = (r[emailCol] ?? "").trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 254) {
      skipped++;
      continue;
    }
    const name = nameCols.map((i) => (r[i] ?? "").trim()).filter(Boolean).join(" ").slice(0, 120) || null;
    const answers = capAnswers(
      headers.flatMap((h, i): [string, string][] => (i === emailCol || i === tsCol || nameCols.includes(i) ? [] : [[h, r[i] ?? ""]])),
    );
    const row: FormContactRow = { email, name, form, submitted_at: tsCol >= 0 ? toIso(r[tsCol] ?? "") : null, answers };
    const prev = byEmail.get(email);
    if (prev) {
      duplicates++;
      byEmail.set(email, { ...prev, ...row, name: row.name ?? prev.name, answers: capAnswers(Object.entries({ ...prev.answers, ...row.answers })) });
    } else byEmail.set(email, row);
  }
  return {
    rows: [...byEmail.values()],
    emailColumn: headers[emailCol],
    nameColumns: nameCols.map((i) => headers[i]),
    skipped,
    duplicates,
  };
}

/** Fills {first_name} and {name} in an outreach message. Unknown names read as "there". */
export function personalize(text: string, name: string | null | undefined): string {
  const full = (name ?? "").trim();
  const first = full.split(/\s+/)[0] ?? "";
  return text.replace(/\{\s*first_name\s*\}/gi, first || "there").replace(/\{\s*name\s*\}/gi, full || "there");
}
