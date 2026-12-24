// Rank the differences by the size of the change in one amount column, so the
// reader sees the row that moves the most money first instead of row order.
import type { DiffResult, ParsedFile, RowChange } from "@/types";

export interface RankedChange {
  change: RowChange;
  before: number | null;
  after: number | null;
  delta: number;
}

export interface DollarRank {
  column: string;
  ranked: RankedChange[];
  /** Changed rows with no change in the amount column (status, date, text). */
  noAmountChange: number;
  /** Sum of the signed changes: what the total of the column moved by. */
  net: number;
  /** Sum of the absolute changes: how much money moved in either direction. */
  gross: number;
}

const NAME_HINT = /amount|total|price|cost|balance|paid|due|value|revenue|sales|spend|fee|\$/i;

/** A plain amount: 1200, 1,200.50, $1,200.50, -40, (40.00). Anything else is null. */
export function toAmount(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const s = value.trim();
  const m = /^(-?)(\(?)\$?(\d{1,3}(?:,\d{3})+|\d+)?(\.\d+)?(\)?)$/.exec(s);
  if (!m || (!m[3] && !m[4]) || (m[2] === "(") !== (m[5] === ")")) return null;
  const n = Number(`${(m[3] ?? "0").replace(/,/g, "")}${m[4] ?? ""}`);
  return m[1] === "-" || m[2] === "(" ? -n : n;
}

function mostlyAmounts(file: ParsedFile, column: string): boolean {
  let filled = 0;
  let amounts = 0;
  for (const row of file.rows) {
    const v = row[column];
    if (v === null || v === undefined || v === "") continue;
    filled++;
    if (toAmount(v) !== null) amounts++;
  }
  return filled > 0 && amounts / filled >= 0.8;
}

/**
 * Columns both files share, outside the key, whose values read as amounts.
 * Columns whose name says money come first. `preferred` is the first of those,
 * or null when no name says money (the reader then picks one).
 */
export function amountColumns(
  fileA: ParsedFile,
  fileB: ParsedFile,
  keyColumns: string[]
): { columns: string[]; preferred: string | null } {
  const inB = new Set(fileB.columns.map((c) => c.name));
  const shared = fileA.columns
    .map((c) => c.name)
    .filter((n) => inB.has(n) && !keyColumns.includes(n))
    .filter((n) => mostlyAmounts(fileA, n) && mostlyAmounts(fileB, n));
  const hinted = shared.filter((n) => NAME_HINT.test(n));
  return { columns: [...hinted, ...shared.filter((n) => !NAME_HINT.test(n))], preferred: hinted[0] ?? null };
}

export function rankByAmount(
  result: DiffResult,
  fileA: ParsedFile,
  fileB: ParsedFile,
  column: string
): DollarRank {
  const ranked: RankedChange[] = [];
  let noAmountChange = 0;

  for (const change of result.rowChanges) {
    let before: number | null = null;
    let after: number | null = null;
    if (change.type === "removed") {
      before = toAmount(fileA.rows[change.rowIndex]?.[column]);
    } else if (change.type === "added") {
      after = toAmount(fileB.rows[change.rowIndex]?.[column]);
    } else {
      const cell = change.changes.find((c) => c.column === column);
      if (cell) {
        before = toAmount(cell.oldValue);
        after = toAmount(cell.newValue);
      }
    }
    // A blank or unreadable amount counts as zero only on the side that has a row.
    const delta =
      change.type === "removed" ? -(before ?? 0) : change.type === "added" ? (after ?? 0) : before !== null && after !== null ? after - before : 0;
    // Cents, so sums and ranks do not carry binary rounding.
    const rounded = Math.round(delta * 100) / 100;
    if (rounded === 0) noAmountChange++;
    else ranked.push({ change, before, after, delta: rounded });
  }

  // Largest move first; equal moves keep the report's own order.
  const order = new Map(ranked.map((r, i) => [r, i]));
  ranked.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || order.get(a)! - order.get(b)!);

  const cents = (n: number) => Math.round(n * 100) / 100;
  return {
    column,
    ranked,
    noAmountChange,
    net: cents(ranked.reduce((s, r) => s + r.delta, 0)),
    gross: cents(ranked.reduce((s, r) => s + Math.abs(r.delta), 0)),
  };
}

export function formatAmount(n: number, signed = false): string {
  const body = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n < 0) return `-${body}`;
  return signed && n > 0 ? `+${body}` : body;
}
