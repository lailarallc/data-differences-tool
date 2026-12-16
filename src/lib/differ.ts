import type { CellDiff, ColumnMetadata, DiffConfig, DiffResult, ParsedFile, RowChange } from "@/types";
import { analyzeColumns, buildColumnChanges } from "@/lib/column-detector";
import { valuesAreEqual, normalizeValue } from "@/lib/normalizer";

const KEY_SEPARATOR = "\x00";

const textMeta = (name: string): ColumnMetadata => ({ name, detectedType: "text", index: 0 });

// The type a column pair is compared as. Each file's type comes from its own
// cells, and a CSV reads every cell as text while an XLSX of the same data
// reads dates and numbers natively. Using File A's type alone made the result
// depend on upload order: a text "1/15/2024" against a Date cell matched one
// way round and differed the other. When one side is plain text (or empty)
// and the other is a date or number, compare as the specific type; the date
// and number normalizers fall back to the trimmed text for values they cannot
// read, so nothing is coerced that does not parse. A text-formatted ("@")
// column on either side is compared as text, since its leading zeros are data.
// A number-vs-date pair, or matching types, keep File A's type as before.
function resolveComparisonMeta(
  name: string,
  metaA: ColumnMetadata | undefined,
  metaB: ColumnMetadata | undefined
): ColumnMetadata {
  if (!metaA) return metaB ?? textMeta(name);
  if (!metaB || metaA.detectedType === metaB.detectedType) return metaA;
  if (metaA.formatString === "@") return metaA;
  if (metaB.formatString === "@") return { ...metaB, name: metaA.name };
  const isLoose = (t: ColumnMetadata["detectedType"]) => t === "text" || t === "unknown";
  if (isLoose(metaA.detectedType) && !isLoose(metaB.detectedType)) {
    return { ...metaA, detectedType: metaB.detectedType };
  }
  return metaA;
}

function buildCompositeKey(
  row: Record<string, unknown>,
  keyColumns: string[],
  columnMeta: Map<string, ColumnMetadata>,
  config: DiffConfig
): string {
  return keyColumns
    .map((col) => {
      const val = row[col];
      if (val == null || val === "") return "";
      const meta = columnMeta.get(col) ?? textMeta(col);
      const normalized = normalizeValue(val, meta, config);
      return config.caseSensitive ? normalized : normalized.toLowerCase();
    })
    .join(KEY_SEPARATOR);
}

function buildRowIndex(
  rows: Record<string, unknown>[],
  keyColumns: string[],
  columnMeta: Map<string, ColumnMetadata>,
  config: DiffConfig
): { index: Map<string, number>; duplicates: Map<string, number[]> } {
  const index = new Map<string, number>();
  const duplicates = new Map<string, number[]>();

  for (let i = 0; i < rows.length; i++) {
    const key = buildCompositeKey(rows[i]!, keyColumns, columnMeta, config);
    if (index.has(key)) {
      if (!duplicates.has(key)) {
        duplicates.set(key, [index.get(key)!]);
      }
      duplicates.get(key)!.push(i);
    }
    index.set(key, i);
  }
  return { index, duplicates };
}

export function computeDiff(
  fileA: ParsedFile,
  fileB: ParsedFile,
  config: DiffConfig
): DiffResult {
  const columnMapping = analyzeColumns(fileA, fileB);
  const columnChanges = buildColumnChanges(columnMapping);
  const warnings: string[] = [];

  // Build column pairs for comparison: exact matches + renamed pairs
  const comparisonColumns: { nameA: string; nameB: string }[] = [
    ...columnMapping.matched,
    ...columnMapping.renamed.map((r) => ({ nameA: r.oldName, nameB: r.newName })),
  ];

  const colMetaMapA = new Map(fileA.columns.map((c) => [c.name, c]));
  const colMetaMapB = new Map(fileB.columns.map((c) => [c.name, c]));

  // Both files must build keys with the same type, or a date key typed as text
  // in one file and as a date in the other never matches.
  const keyMeta = new Map(
    config.keyColumns.map((col) => [
      col,
      resolveComparisonMeta(col, colMetaMapA.get(col), colMetaMapB.get(col)),
    ])
  );

  const { index: indexA, duplicates: dupsA } = buildRowIndex(
    fileA.rows, config.keyColumns, keyMeta, config
  );
  const { index: indexB, duplicates: dupsB } = buildRowIndex(
    fileB.rows, config.keyColumns, keyMeta, config
  );

  // A key column the user picked from File A may not exist in File B (e.g. it
  // was renamed there). Reading it off File B rows yields blank keys for every
  // row, so everything collapses to added/removed. Warn rather than pretend.
  const namesB = new Set(fileB.columns.map((c) => c.name));
  const renamedFromA = new Set(columnMapping.renamed.map((r) => r.oldName));
  for (const key of config.keyColumns) {
    if (!namesB.has(key)) {
      const hint = renamedFromA.has(key)
        ? " It appears to have been renamed in File B. Re-compare using the matching File B column as the key."
        : "";
      warnings.push(
        `Key column "${key}" is not present in File B, so results may be unreliable.${hint}`
      );
    }
  }

  // Report rows *dropped* (occurrences minus the one kept), so the number
  // agrees with excludedRowCount rather than counting total occurrences.
  if (dupsA.size > 0) {
    const dropped = Array.from(dupsA.values()).reduce((sum, arr) => sum + arr.length - 1, 0);
    warnings.push(`File A: ${dropped} duplicate row${dropped === 1 ? "" : "s"} across ${dupsA.size} key${dupsA.size === 1 ? "" : "s"} dropped from comparison. Only the last occurrence of each key is compared.`);
  }
  if (dupsB.size > 0) {
    const dropped = Array.from(dupsB.values()).reduce((sum, arr) => sum + arr.length - 1, 0);
    warnings.push(`File B: ${dropped} duplicate row${dropped === 1 ? "" : "s"} across ${dupsB.size} key${dupsB.size === 1 ? "" : "s"} dropped from comparison. Only the last occurrence of each key is compared.`);
  }

  const rowChanges: RowChange[] = [];
  let unchangedCount = 0;

  // Find removed rows (in A but not in B)
  for (const [key, rowIdx] of indexA) {
    if (!indexB.has(key)) {
      const row = fileA.rows[rowIdx]!;
      const keyValues: Record<string, unknown> = {};
      for (const col of config.keyColumns) {
        keyValues[col] = row[col];
      }
      rowChanges.push({ type: "removed", keyValues, rowIndex: rowIdx });
    }
  }

  // Find added rows (in B but not in A)
  for (const [key, rowIdx] of indexB) {
    if (!indexA.has(key)) {
      const row = fileB.rows[rowIdx]!;
      const keyValues: Record<string, unknown> = {};
      for (const col of config.keyColumns) {
        keyValues[col] = row[col];
      }
      rowChanges.push({ type: "added", keyValues, rowIndex: rowIdx });
    }
  }

  // Find modified rows (in both, compare overlapping + renamed columns)
  for (const [key, rowIdxA] of indexA) {
    const rowIdxB = indexB.get(key);
    if (rowIdxB === undefined) continue;

    const rowA = fileA.rows[rowIdxA]!;
    const rowB = fileB.rows[rowIdxB]!;
    const changes: CellDiff[] = [];

    for (const { nameA, nameB } of comparisonColumns) {
      if (config.keyColumns.includes(nameA)) continue;

      const colMeta = resolveComparisonMeta(nameA, colMetaMapA.get(nameA), colMetaMapB.get(nameB));

      const valA = rowA[nameA];
      const valB = rowB[nameB];

      if (!valuesAreEqual(valA, valB, colMeta, config)) {
        const normalizedA = normalizeValue(valA, colMeta, config);
        const normalizedB = normalizeValue(valB, colMeta, config);
        // wasNormalized flags a reported difference where tolerant matching
        // actually reshaped a value (whitespace, numeric, date formatting), so
        // the reader knows the values were compared after normalizing. In
        // case-insensitive mode normalizeValue lowercases as its last step, so
        // fold the raw baseline the same way — otherwise every cased text change
        // ("Active" → "Closed") trips the tag even though case had nothing to do
        // with why the cells differ.
        const foldRaw = (v: unknown) => {
          const s = String(v ?? "");
          return config.caseSensitive ? s : s.toLowerCase();
        };
        const wasNormalized = foldRaw(valA) !== normalizedA || foldRaw(valB) !== normalizedB;

        changes.push({
          column: nameA !== nameB ? `${nameA} → ${nameB}` : nameA,
          oldValue: valA,
          newValue: valB,
          wasNormalized,
        });
      }
    }

    if (changes.length > 0) {
      const keyValues: Record<string, unknown> = {};
      for (const col of config.keyColumns) {
        keyValues[col] = rowA[col];
      }
      rowChanges.push({ type: "modified", keyValues, rowIndex: rowIdxA, changes });
    } else {
      unchangedCount++;
    }
  }

  // Reconcile raw row counts against distinct-key counts. Duplicate keys (and
  // blank keys, which collapse into a single "" bucket) drop rows from the
  // comparison, so added/removed/modified can all be 0 even when the files
  // differ. Surfacing the excluded count keeps an "identical" verdict honest.
  const distinctKeysA = indexA.size;
  const distinctKeysB = indexB.size;
  const excludedRowCount =
    (fileA.rows.length - distinctKeysA) + (fileB.rows.length - distinctKeysB);

  return {
    summary: {
      totalRowsA: fileA.rowCount,
      totalRowsB: fileB.rowCount,
      addedCount: rowChanges.filter((r) => r.type === "added").length,
      removedCount: rowChanges.filter((r) => r.type === "removed").length,
      modifiedCount: rowChanges.filter((r) => r.type === "modified").length,
      unchangedCount,
      distinctKeysA,
      distinctKeysB,
      excludedRowCount,
    },
    columnChanges,
    rowChanges,
    keyColumnsUsed: config.keyColumns,
    config,
    warnings,
  };
}
