import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";
import utc from "dayjs/plugin/utc";

import type { ColumnMetadata, DiffConfig } from "@/types";

dayjs.extend(customParseFormat);
dayjs.extend(utc);

const DATE_FORMATS = [
  "YYYY-MM-DD",
  "MM/DD/YYYY",
  "DD/MM/YYYY",
  "M/D/YYYY",
  "MMM D, YYYY",
  "MMMM D, YYYY",
];

// The tolerance an "exact" comparison uses: wide enough to absorb
// floating-point noise, too narrow to hide any real difference. The workflow
// applies it when the user picks "0 (exact)", and the export labels any
// tolerance at or below it as exact.
export const DEFAULT_NUMERIC_TOLERANCE = 1e-9;

const CURRENCY_SYMBOLS = /[$€£]/g; // $, euro, pound

// A number whose commas, if present, are valid thousands separators.
const THOUSANDS_GROUPED = /^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/;

// Strip currency symbols and thousands separators down to bare numeric text.
// Commas are removed only when they form valid thousands grouping; a malformed
// value like "1,2,3" keeps its commas so Number() yields NaN and the value is
// compared as text, instead of collapsing to 123 and falsely matching an
// unrelated 123. Shared by normalizeNumeric and valuesAreEqual so the two
// numeric paths cannot drift apart.
function stripNumericFormatting(value: unknown): string {
  const trimmed = String(value).trim().replace(CURRENCY_SYMBOLS, "");
  if (trimmed.includes(",") && !THOUSANDS_GROUPED.test(trimmed)) {
    return trimmed;
  }
  return trimmed.replace(/,/g, "");
}

// Plain decimal or exponent notation, nothing else. Number() alone accepts ""
// and whitespace (as 0), hex ("0x10" as 16) and "Infinity", so a blank-looking
// or code-like text cell compared equal to a number it does not represent.
const PLAIN_NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;

// The numeric value of a cell after stripping currency and thousands
// separators, or NaN when what is left is not a plain number.
function parseNumeric(value: unknown): number {
  const str = stripNumericFormatting(value);
  return PLAIN_NUMBER.test(str) ? Number(str) : NaN;
}

// Excel epoch: Jan 0, 1900 = serial 1. JS epoch offset: 25569 days.
const EXCEL_SERIAL_MIN = 1;
const EXCEL_SERIAL_MAX = 2958465;

function isExcelDateSerial(value: unknown): boolean {
  if (typeof value !== "number") return false;
  return value >= EXCEL_SERIAL_MIN && value <= EXCEL_SERIAL_MAX;
}

function excelSerialToISO(serial: number): string {
  // Excel serial 1 = 1900-01-01. Offset 25569 aligns with JS epoch.
  // (Excel has a known Lotus 1-2-3 bug treating 1900 as a leap year,
  // but for dates after 1900-03-01 this offset is correct.)
  const ms = (serial - 25569) * 86400000;
  const date = new Date(ms);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function normalizeNumeric(value: unknown): string {
  if (value == null || value === "") return "";

  const num = parseNumeric(value);
  if (Number.isNaN(num)) return String(value).trim();
  return String(num);
}

/**
 * The calendar day of a date-only `Date`, or null when the value carries a time.
 *
 * SheetJS anchors a parsed date two ways: ISO text ("2024-01-15") at UTC
 * midnight, slash text ("01/15/2024") at local midnight. Reading UTC parts
 * alone gives the previous day east of UTC for local-midnight dates (midnight
 * Jan 15 in Tokyo is 15:00 Jan 14 UTC); reading local parts alone does the same
 * west of UTC for UTC-midnight dates. A value at midnight on either clock is a
 * date-only cell, and that clock's parts give the day the file shows.
 */
export function calendarDateOf(value: Date): string | null {
  const pad = (n: number) => String(n).padStart(2, "0");
  if (
    value.getUTCHours() === 0 && value.getUTCMinutes() === 0 &&
    value.getUTCSeconds() === 0 && value.getUTCMilliseconds() === 0
  ) {
    return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
  }
  if (
    value.getHours() === 0 && value.getMinutes() === 0 &&
    value.getSeconds() === 0 && value.getMilliseconds() === 0
  ) {
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  return null;
}

function normalizeDate(value: unknown): string {
  if (value == null || value === "") return "";

  // Handle Excel date serial numbers
  if (typeof value === "number" && isExcelDateSerial(value)) {
    return excelSerialToISO(value);
  }

  // Handle Date objects (from SheetJS cellDates or user-provided data).
  // A date-only value gives its calendar day whichever clock SheetJS anchored
  // it to; a value with a time keeps the UTC day, as before.
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    const dateOnly = calendarDateOf(value);
    if (dateOnly) return dateOnly;
    const year = value.getUTCFullYear();
    const month = String(value.getUTCMonth() + 1).padStart(2, "0");
    const day = String(value.getUTCDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  const str = String(value).trim();
  if (str === "") return "";

  // Try each format with strict parsing. UTC-anchored like every other branch
  // of this function: a local-anchored parse happens to produce the right
  // calendar date today only because the format strings carry no time, so
  // parse-local + format-local cancel out. That cancellation is a coincidence
  // of the current DATE_FORMATS list, not a property of the code — add one
  // time-bearing format and it breaks.
  for (const fmt of DATE_FORMATS) {
    const parsed = dayjs.utc(str, fmt, true);
    if (parsed.isValid()) {
      return parsed.format("YYYY-MM-DD");
    }
  }

  // Fallback: try native Date parsing for ISO-like strings. Parse and format
  // in UTC — dayjs(str) resolves an instant, and formatting it in the browser's
  // local zone shifts the calendar date. Under a negative offset, two
  // timestamps a day apart in UTC could normalize to the same date and compare
  // equal. This matches the Date-object branch above, which is already UTC.
  const fallback = dayjs.utc(str);
  if (fallback.isValid()) {
    return fallback.format("YYYY-MM-DD");
  }

  // If nothing works, return trimmed string
  return str;
}

function normalizeText(value: unknown): string {
  if (value == null || value === "") return "";
  return String(value).trim().replace(/\s+/g, " ");
}

/**
 * Normalizes a single cell value for comparison based on detected column type.
 * Returns a canonical string representation.
 */
export function normalizeValue(
  value: unknown,
  columnMeta: ColumnMetadata,
  config: DiffConfig
): string {
  if (value == null || value === "") return "";

  let normalized: string;

  switch (columnMeta.detectedType) {
    case "number": {
      normalized = normalizeNumeric(value);
      break;
    }
    case "date": {
      normalized = normalizeDate(value);
      break;
    }
    case "text":
    case "unknown":
    default: {
      // If format is '@' (text-formatted), preserve original string but trim
      if (columnMeta.formatString === "@") {
        normalized = String(value).trim();
      } else {
        normalized = normalizeText(value);
      }
      break;
    }
  }

  if (!config.caseSensitive) {
    normalized = normalized.toLowerCase();
  }

  return normalized;
}

/**
 * Compares two cell values with type-aware normalization and tolerance.
 * Returns true if values are considered equal after normalization.
 */
export function valuesAreEqual(
  a: unknown,
  b: unknown,
  columnMeta: ColumnMetadata,
  config: DiffConfig
): boolean {
  // Both null/undefined/empty are equal
  const aEmpty = a == null || a === "";
  const bEmpty = b == null || b === "";
  if (aEmpty && bEmpty) return true;
  if (aEmpty !== bEmpty) return false;

  // For numeric columns, compare with tolerance
  if (columnMeta.detectedType === "number") {
    const aNum = parseNumeric(a);
    const bNum = parseNumeric(b);

    if (!Number.isNaN(aNum) && !Number.isNaN(bNum)) {
      // Binary subtraction overshoots: 1.01 - 1.00 is 0.010000000000000009, so
      // a difference of exactly the chosen tolerance read as outside it. Allow
      // a few units of rounding error, scaled to the operands' magnitude, but
      // never more than a millionth of the tolerance itself. Uncapped, the slack
      // grows with the operands (about 1.1 at 1.2e15), so two 16-digit IDs one
      // apart compared equal even in exact mode.
      const roundingSlack = Math.min(
        4 * Number.EPSILON * Math.max(Math.abs(aNum), Math.abs(bNum)),
        config.numericTolerance * 1e-6
      );
      return Math.abs(aNum - bNum) <= config.numericTolerance + roundingSlack;
    }
  }

  // For all types, fall back to normalized string comparison
  const normalizedA = normalizeValue(a, columnMeta, config);
  const normalizedB = normalizeValue(b, columnMeta, config);
  return normalizedA === normalizedB;
}
