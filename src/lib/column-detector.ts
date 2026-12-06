import type { ColumnChange, ParsedFile } from "@/types";

export interface KeyDetectionResult {
  detected: string[] | null;
  explanation: string;
  candidates: { column: string; reason: string; uniqueInBoth: boolean }[];
}

export interface ColumnMapping {
  matched: { nameA: string; nameB: string }[];
  added: string[];
  removed: string[];
  renamed: { oldName: string; newName: string; confidence: number }[];
  reordered: boolean;
}

// --- Column Analysis (U5) ---

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  let curr = new Array<number>(n + 1);

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j]! + 1,
        curr[j - 1]! + 1,
        prev[j - 1]! + cost
      );
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n]!;
}

// Column headers longer than this are not plausible rename pairs. The cap also
// bounds levenshteinDistance's O(m*n) cost: without it, a file with a few
// very long, near-identical headers (each a single cell, well within the file
// size limit) forces ~10^10 operations and freezes the tab.
const MAX_HEADER_LENGTH_FOR_SIMILARITY = 200;

function nameSimilarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  if (maxLen > MAX_HEADER_LENGTH_FOR_SIMILARITY) return 0;
  return 1 - levenshteinDistance(a.toLowerCase(), b.toLowerCase()) / maxLen;
}

// Split a header into lower-case word tokens, dropping a plural "s" so that
// "lbs" and "lb" count as the same word.
function headerTokens(name: string): Set<string> {
  const tokens = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((t) => (t.length > 2 && t.endsWith("s") ? t.slice(0, -1) : t));
  return new Set(tokens);
}

// Word-level similarity: a rename that inserts or drops one word
// ("case_weight_lbs" -> "case_gross_weight_lb") shares most of its words even
// though its character distance is large.
function tokenSimilarity(a: string, b: string): number {
  if (Math.max(a.length, b.length) > MAX_HEADER_LENGTH_FOR_SIMILARITY) return 0;
  const ta = headerTokens(a);
  const tb = headerTokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / (ta.size + tb.size - shared);
}

// For two mostly numeric columns, exact value overlap is too strict: a
// re-measured weight column shares few exact values with the original. Score
// the share of distinct values in A that have a value in B within 2%.
function numericNearOverlap(setA: Set<string>, setB: Set<string>): number {
  const toNums = (s: Set<string>) => {
    const out: number[] = [];
    for (const v of s) {
      const n = Number(v);
      if (v.trim() !== "" && Number.isFinite(n)) out.push(n);
    }
    return out;
  };
  const a = toNums(setA);
  const b = toNums(setB).sort((x, y) => x - y);
  if (a.length === 0 || b.length === 0) return 0;
  if (a.length < setA.size * 0.8 || b.length < setB.size * 0.8) return 0;
  let near = 0;
  for (const x of a) {
    let lo = 0;
    let hi = b.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (b[mid]! < x) lo = mid + 1;
      else hi = mid;
    }
    const tol = Math.max(Math.abs(x) * 0.02, 1e-9);
    const candidates = [b[lo], b[lo - 1]].filter((v): v is number => v !== undefined);
    if (candidates.some((v) => Math.abs(v - x) <= tol)) near++;
  }
  return near / a.length;
}

function jaccardSimilarity(setA: Set<string>, setB: Set<string>): number {
  // Two empty value-sets share no evidence of being the same column. Scoring
  // them 1 (the naive 0/0 → identical reading) let two all-blank columns clear
  // the rename threshold on name similarity alone and report a spurious rename.
  // No content = no content signal = 0; a real rename still needs value overlap.
  if (setA.size === 0 && setB.size === 0) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function getColumnValues(rows: Record<string, unknown>[], column: string): Set<string> {
  const values = new Set<string>();
  for (const row of rows) {
    const val = row[column];
    if (val != null && val !== "") {
      values.add(String(val));
    }
  }
  return values;
}

export function analyzeColumns(fileA: ParsedFile, fileB: ParsedFile): ColumnMapping {
  const namesA = fileA.columns.map((c) => c.name);
  const namesB = fileB.columns.map((c) => c.name);

  const matched: ColumnMapping["matched"] = [];
  const unmatchedA = new Set(namesA);
  const unmatchedB = new Set(namesB);

  // Step 1: Exact name matching
  for (const name of namesA) {
    if (unmatchedB.has(name)) {
      matched.push({ nameA: name, nameB: name });
      unmatchedA.delete(name);
      unmatchedB.delete(name);
    }
  }

  // Step 2: Rename detection via combined score
  const renamed: ColumnMapping["renamed"] = [];
  const renameCandidates: { oldName: string; newName: string; score: number }[] = [];

  // Precompute each unmatched B column's value-set once. Rebuilding it inside
  // the inner loop was O(colsA × colsB × rows) and could freeze the tab on wide
  // files near the row cap.
  const valuesByNewName = new Map<string, Set<string>>();
  for (const newName of unmatchedB) {
    valuesByNewName.set(newName, getColumnValues(fileB.rows, newName));
  }

  for (const oldName of unmatchedA) {
    const valuesA = getColumnValues(fileA.rows, oldName);
    for (const newName of unmatchedB) {
      const valuesB = valuesByNewName.get(newName)!;
      const nameScore = Math.max(nameSimilarity(oldName, newName), tokenSimilarity(oldName, newName));
      // Near-overlap is only trusted when the headers share most of their words;
      // otherwise two unrelated measurements with similar ranges (a length and a
      // width) would pair up.
      const wordsAgree = tokenSimilarity(oldName, newName) >= 0.6;
      const contentScore = Math.max(
        jaccardSimilarity(valuesA, valuesB),
        wordsAgree ? numericNearOverlap(valuesA, valuesB) : 0
      );
      const combined = 0.4 * nameScore + 0.6 * contentScore;
      if (combined > 0.7) {
        renameCandidates.push({ oldName, newName, score: combined });
      }
    }
  }

  // Greedy assignment: highest score first
  renameCandidates.sort((a, b) => b.score - a.score);
  const assignedA = new Set<string>();
  const assignedB = new Set<string>();

  for (const candidate of renameCandidates) {
    if (assignedA.has(candidate.oldName) || assignedB.has(candidate.newName)) continue;
    renamed.push({
      oldName: candidate.oldName,
      newName: candidate.newName,
      confidence: candidate.score,
    });
    assignedA.add(candidate.oldName);
    assignedB.add(candidate.newName);
    unmatchedA.delete(candidate.oldName);
    unmatchedB.delete(candidate.newName);
  }

  // Step 3: Remaining unmatched are added/removed
  const removed = Array.from(unmatchedA);
  const added = Array.from(unmatchedB);

  // Step 4: Reorder detection — compare index positions of matched columns
  let reordered = false;
  const indexMapA = new Map(fileA.columns.map((c) => [c.name, c.index]));
  const indexMapB = new Map(fileB.columns.map((c) => [c.name, c.index]));

  const matchedPairs = [...matched, ...renamed.map((r) => ({ nameA: r.oldName, nameB: r.newName }))];
  for (let i = 0; i < matchedPairs.length - 1; i++) {
    const pairI = matchedPairs[i]!;
    const pairJ = matchedPairs[i + 1]!;
    const orderA = (indexMapA.get(pairI.nameA) ?? 0) < (indexMapA.get(pairJ.nameA) ?? 0);
    const orderB = (indexMapB.get(pairI.nameB) ?? 0) < (indexMapB.get(pairJ.nameB) ?? 0);
    if (orderA !== orderB) {
      reordered = true;
      break;
    }
  }

  return { matched, added, removed, renamed, reordered };
}

export function buildColumnChanges(mapping: ColumnMapping): ColumnChange[] {
  const changes: ColumnChange[] = [];

  for (const name of mapping.added) {
    changes.push({ type: "added", columnName: name });
  }
  for (const name of mapping.removed) {
    changes.push({ type: "removed", columnName: name });
  }
  for (const r of mapping.renamed) {
    changes.push({
      type: "renamed",
      oldName: r.oldName,
      newName: r.newName,
      confidence: r.confidence,
    });
  }
  if (mapping.reordered) {
    // No per-column indices: reorder is a whole-schema observation, and the UI
    // renders a flat "Columns reordered" label. Carrying bogus indices (they
    // were always column 0's) was misleading dead data.
    changes.push({ type: "reordered" });
  }
  return changes;
}

// --- Key Column Detection (U7) ---

/**
 * Check whether all values in a given column are unique across the rows.
 * Treats stringified values so that 1 and "1" are considered the same.
 */
function hasUniqueValues(
  rows: Record<string, unknown>[],
  column: string
): boolean {
  const seen = new Set<string>();
  for (const row of rows) {
    const val = String(row[column] ?? "");
    if (seen.has(val)) return false;
    seen.add(val);
  }
  return rows.length > 0;
}

/**
 * Automatically detect likely key columns by inspecting column names and
 * value uniqueness in both files.
 *
 * Priority order:
 * 1. Column named exactly "id" (case-insensitive)
 * 2. Columns matching the *_id pattern (case-insensitive)
 * 3. Column named "key" (case-insensitive)
 * 4. First column with all-unique values in both files
 */
export function detectKeyColumns(
  fileA: ParsedFile,
  fileB: ParsedFile
): KeyDetectionResult {
  const candidates: KeyDetectionResult["candidates"] = [];
  const columnNames = fileA.columns.map((c) => c.name);

  // Helper: test a column and record it as a candidate
  function testCandidate(
    column: string,
    reason: string
  ): { column: string; reason: string; uniqueInBoth: boolean } {
    const uniqueA = hasUniqueValues(fileA.rows, column);
    const uniqueB = hasUniqueValues(fileB.rows, column);
    const uniqueInBoth = uniqueA && uniqueB;
    const candidate = { column, reason, uniqueInBoth };
    candidates.push(candidate);
    return candidate;
  }

  // 1. Look for column named exactly "id" (case-insensitive)
  const idColumn = columnNames.find((n) => n.toLowerCase() === "id");
  if (idColumn) {
    const result = testCandidate(idColumn, 'Column named "id"');
    if (result.uniqueInBoth) {
      return {
        detected: [idColumn],
        explanation: `Detected '${idColumn}' as key — all values unique in both files`,
        candidates,
      };
    }
  }

  // 2. Look for columns matching *_id pattern (case-insensitive)
  const idSuffixColumns = columnNames.filter((n) =>
    /_id$/i.test(n)
  );
  for (const col of idSuffixColumns) {
    const result = testCandidate(col, "Column name matches *_id pattern");
    if (result.uniqueInBoth) {
      return {
        detected: [col],
        explanation: `Detected '${col}' as key — all values unique in both files`,
        candidates,
      };
    }
  }

  // 3. Look for column named "key" (case-insensitive)
  const keyColumn = columnNames.find((n) => n.toLowerCase() === "key");
  if (keyColumn) {
    const result = testCandidate(keyColumn, 'Column named "key"');
    if (result.uniqueInBoth) {
      return {
        detected: [keyColumn],
        explanation: `Detected '${keyColumn}' as key — all values unique in both files`,
        candidates,
      };
    }
  }

  // 4. Fall back to first column with all-unique values in both files
  for (const col of columnNames) {
    // Skip columns we already tested
    if (candidates.some((c) => c.column === col)) continue;

    const result = testCandidate(col, "First column with unique values");
    if (result.uniqueInBoth) {
      return {
        detected: [col],
        explanation: `Detected '${col}' as key — all values unique in both files`,
        candidates,
      };
    }
  }

  // No valid key found
  return {
    detected: null,
    explanation:
      "No column with unique values found in both files. Please select key columns manually.",
    candidates,
  };
}
