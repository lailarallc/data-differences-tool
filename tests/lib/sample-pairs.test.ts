// Locks the figures the page states about its two built-in samples.
import { describe, it, expect } from "vitest";
import { computeDiff } from "@/lib/differ";
import { rankByAmount, amountColumns, toAmount, formatAmount } from "@/lib/dollar-rank";
import { doubleEntryStats } from "@/lib/double-entry";
import { VERSIONS_BEFORE, VERSIONS_AFTER, VERSIONS_CONFIG, ENTRY_FIRST, ENTRY_SECOND, ENTRY_CONFIG } from "@/lib/sample-pairs";

describe("versions sample, ranked by dollars", () => {
  const result = computeDiff(VERSIONS_BEFORE, VERSIONS_AFTER, VERSIONS_CONFIG);
  const rank = rankByAmount(result, VERSIONS_BEFORE, VERSIONS_AFTER, "amount");

  it("counts the changes", () => {
    expect(result.summary).toMatchObject({ addedCount: 3, removedCount: 2, modifiedCount: 10, unchangedCount: 28 });
  });
  it("puts the decimal slip first: INV-2031, 1,240.00 to 12,400.00", () => {
    expect(rank.ranked[0]!.change.keyValues.invoice_id).toBe("INV-2031");
    expect(rank.ranked[0]!.delta).toBe(11160);
    expect(rank.ranked.map((r) => Math.abs(r.delta))).toEqual([11160, 6275, 4820, 1512.75, 915, 388.4, 360, 165, 54, 0.5]);
  });
  it("sums the moves and leaves the no-dollar changes out of the rank", () => {
    expect(rank.noAmountChange).toBe(5);
    expect(rank.gross).toBe(25650.65);
    expect(rank.net).toBe(13352.65);
  });
  it("offers amount as the column to rank by", () => {
    expect(amountColumns(VERSIONS_BEFORE, VERSIONS_AFTER, ["invoice_id"])).toEqual({ columns: ["amount"], preferred: "amount" });
  });
});

describe("double-entry sample", () => {
  const result = computeDiff(ENTRY_FIRST, ENTRY_SECOND, ENTRY_CONFIG);
  const s = doubleEntryStats(result, ENTRY_FIRST, ENTRY_SECOND);
  it("counts records and fields", () => {
    expect(s).toMatchObject({ inBoth: 23, agreeRecords: 19, disagreeRecords: 4, onlyFirst: 1, onlySecond: 0, fieldsCompared: 92, fieldsDisagree: 5 });
    expect(s.byField).toEqual([
      { column: "amount", count: 2 },
      { column: "payee", count: 1 },
      { column: "purchase_date", count: 1 },
      { column: "units", count: 1 },
    ]);
  });
});

describe("toAmount", () => {
  it("reads plain amounts and nothing else", () => {
    expect(toAmount("1,200.50")).toBe(1200.5);
    expect(toAmount("$40")).toBe(40);
    expect(toAmount("(40.00)")).toBe(-40);
    expect(toAmount("-.5")).toBe(-0.5);
    expect(toAmount(12)).toBe(12);
    for (const bad of ["", "abc", "12abc", "1,2,3", "(40", "0x10", "2026-12-01", null, undefined]) expect(toAmount(bad)).toBeNull();
  });
  it("formats with two decimals and an optional sign", () => {
    expect(formatAmount(11160, true)).toBe("+11,160.00");
    expect(formatAmount(-360, true)).toBe("-360.00");
  });
});
