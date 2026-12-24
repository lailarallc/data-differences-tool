// Double-entry check: the same batch keyed twice by two people. Neither entry
// is "before" or "after"; a disagreement means someone has to look at the
// source document. Built on the same comparison as the version diff.
import type { DiffResult, ParsedFile, ModifiedRow, RowChange } from "@/types";

export interface DoubleEntryStats {
  /** Records keyed in both entries. */
  inBoth: number;
  agreeRecords: number;
  disagreeRecords: number;
  onlyFirst: number;
  onlySecond: number;
  /** Non-key fields compared across the records keyed in both. */
  fieldsCompared: number;
  fieldsDisagree: number;
  /** Disagreements per field, most first. */
  byField: { column: string; count: number }[];
  disagreements: ModifiedRow[];
  onlyFirstRows: RowChange[];
  onlySecondRows: RowChange[];
}

export function doubleEntryStats(result: DiffResult, first: ParsedFile, second: ParsedFile): DoubleEntryStats {
  const disagreements = result.rowChanges.filter((r): r is ModifiedRow => r.type === "modified");
  const onlyFirstRows = result.rowChanges.filter((r) => r.type === "removed");
  const onlySecondRows = result.rowChanges.filter((r) => r.type === "added");
  const inBoth = disagreements.length + result.summary.unchangedCount;

  // Fields compared per record: columns present under the same name in both
  // entries, plus renamed pairs, minus the key.
  const inSecond = new Set(second.columns.map((c) => c.name));
  const sameName = first.columns.filter((c) => inSecond.has(c.name) && !result.keyColumnsUsed.includes(c.name)).length;
  const renamed = result.columnChanges.filter((c) => c.type === "renamed").length;
  const fieldsCompared = inBoth * (sameName + renamed);

  const counts = new Map<string, number>();
  for (const row of disagreements) for (const cell of row.changes) counts.set(cell.column, (counts.get(cell.column) ?? 0) + 1);
  const byField = [...counts].map(([column, count]) => ({ column, count })).sort((a, b) => b.count - a.count || a.column.localeCompare(b.column));

  return {
    inBoth,
    agreeRecords: result.summary.unchangedCount,
    disagreeRecords: disagreements.length,
    onlyFirst: onlyFirstRows.length,
    onlySecond: onlySecondRows.length,
    fieldsCompared,
    fieldsDisagree: byField.reduce((s, f) => s + f.count, 0),
    byField,
    disagreements,
    onlyFirstRows,
    onlySecondRows,
  };
}
