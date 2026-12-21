import { describe, it, expect } from "vitest";

import { normalizeValue, valuesAreEqual } from "@/lib/normalizer";
import type { ColumnMetadata, DiffConfig } from "@/types";

const numericColumn: ColumnMetadata = {
  name: "amount",
  detectedType: "number",
  index: 0,
};

const dateColumn: ColumnMetadata = {
  name: "date",
  detectedType: "date",
  index: 1,
};

const textColumn: ColumnMetadata = {
  name: "name",
  detectedType: "text",
  index: 2,
};

const textFormattedColumn: ColumnMetadata = {
  name: "code",
  detectedType: "text",
  formatString: "@",
  index: 3,
};

const defaultConfig: DiffConfig = {
  keyColumns: ["id"],
  caseSensitive: true,
  numericTolerance: 1e-9,
};

const caseInsensitiveConfig: DiffConfig = {
  keyColumns: ["id"],
  caseSensitive: false,
  numericTolerance: 1e-9,
};

describe("normalizeValue", () => {
  describe("numeric columns", () => {
    it("strips currency symbols and whitespace", () => {
      expect(normalizeValue("  $12.00 ", numericColumn, defaultConfig)).toBe("12");
    });

    it("normalizes integer strings", () => {
      expect(normalizeValue("$12", numericColumn, defaultConfig)).toBe("12");
    });

    it("strips euro symbol", () => {
      expect(normalizeValue("€100.50", numericColumn, defaultConfig)).toBe("100.5");
    });

    it("strips pound symbol", () => {
      expect(normalizeValue("£99.99", numericColumn, defaultConfig)).toBe("99.99");
    });

    it("strips leading zeros via Number()", () => {
      expect(normalizeValue("007891", numericColumn, defaultConfig)).toBe("7891");
    });

    it("strips commas in numeric strings", () => {
      expect(normalizeValue("1,234,567.89", numericColumn, defaultConfig)).toBe("1234567.89");
    });

    it("strips a single thousands separator", () => {
      expect(normalizeValue("1,000", numericColumn, defaultConfig)).toBe("1000");
    });

    it("does not collapse a value whose commas are not valid thousands separators", () => {
      // "1,2,3" must NOT become 123; it is kept verbatim so it compares as text
      // rather than falsely equalling an unrelated 123.
      expect(normalizeValue("1,2,3", numericColumn, defaultConfig)).toBe("1,2,3");
      expect(normalizeValue("1,23", numericColumn, defaultConfig)).toBe("1,23");
    });
  });

  describe("date columns", () => {
    it("normalizes YYYY-MM-DD to itself", () => {
      expect(normalizeValue("2024-01-15", dateColumn, defaultConfig)).toBe("2024-01-15");
    });

    it("normalizes MM/DD/YYYY to ISO", () => {
      expect(normalizeValue("01/15/2024", dateColumn, defaultConfig)).toBe("2024-01-15");
    });

    it("normalizes MMM D, YYYY to ISO", () => {
      expect(normalizeValue("Jan 15, 2024", dateColumn, defaultConfig)).toBe("2024-01-15");
    });

    it("normalizes MMMM D, YYYY to ISO", () => {
      expect(normalizeValue("January 15, 2024", dateColumn, defaultConfig)).toBe("2024-01-15");
    });

    it("converts Excel date serial 45306 to 2024-01-15", () => {
      expect(normalizeValue(45306, dateColumn, defaultConfig)).toBe("2024-01-15");
    });

    it("anchors strict-format parsing in UTC too", () => {
      // Every branch of normalizeDate is UTC-anchored, not just the ones that
      // produced a wrong date. Run under TZ=America/New_York to confirm.
      expect(normalizeValue("01/15/2024", dateColumn, defaultConfig)).toBe("2024-01-15");
      expect(normalizeValue("2024-01-15", dateColumn, defaultConfig)).toBe("2024-01-15");
      expect(normalizeValue("Jan 15, 2024", dateColumn, defaultConfig)).toBe("2024-01-15");
    });

    it("keeps a UTC timestamp on its UTC calendar date", () => {
      // 02:00Z is the previous day in every negative-offset zone. Formatting in
      // local time would return 2024-01-14 for a US-based user.
      expect(normalizeValue("2024-01-15T02:00:00Z", dateColumn, defaultConfig)).toBe("2024-01-15");
    });

    it("keeps timestamps a day apart in UTC on different dates", () => {
      const earlier = normalizeValue("2024-01-14T23:00:00Z", dateColumn, defaultConfig);
      const later = normalizeValue("2024-01-15T23:00:00Z", dateColumn, defaultConfig);
      expect(earlier).toBe("2024-01-14");
      expect(later).toBe("2024-01-15");
    });
  });

  describe("text columns", () => {
    it("trims and collapses whitespace", () => {
      expect(normalizeValue("  hello   world  ", textColumn, defaultConfig)).toBe("hello world");
    });

    it("preserves leading zeros when format is '@'", () => {
      expect(normalizeValue("007891", textFormattedColumn, defaultConfig)).toBe("007891");
    });

    it("trims text-formatted values", () => {
      expect(normalizeValue("  007891  ", textFormattedColumn, defaultConfig)).toBe("007891");
    });
  });

  describe("case sensitivity", () => {
    it("preserves case when caseSensitive is true", () => {
      expect(normalizeValue("Active", textColumn, defaultConfig)).toBe("Active");
    });

    it("lowercases when caseSensitive is false", () => {
      expect(normalizeValue("Active", textColumn, caseInsensitiveConfig)).toBe("active");
    });
  });

  describe("null/undefined/empty", () => {
    it("normalizes null to empty string", () => {
      expect(normalizeValue(null, textColumn, defaultConfig)).toBe("");
    });

    it("normalizes undefined to empty string", () => {
      expect(normalizeValue(undefined, textColumn, defaultConfig)).toBe("");
    });

    it("normalizes empty string to empty string", () => {
      expect(normalizeValue("", textColumn, defaultConfig)).toBe("");
    });
  });
});

describe("valuesAreEqual", () => {
  describe("AE1: numeric equivalence with currency and whitespace", () => {
    it("treats '  $12.00 ' and '$12' as equal in numeric column", () => {
      expect(valuesAreEqual("  $12.00 ", "$12", numericColumn, defaultConfig)).toBe(true);
    });

    it("treats values within tolerance as equal", () => {
      const config: DiffConfig = { ...defaultConfig, numericTolerance: 0.01 };
      expect(valuesAreEqual("100.001", "100.005", numericColumn, config)).toBe(true);
    });

    it("treats values outside tolerance as not equal", () => {
      expect(valuesAreEqual("100", "101", numericColumn, defaultConfig)).toBe(false);
    });

    it("treats a difference exactly equal to the tolerance as equal despite float error", () => {
      // 1.01 - 1.00 is 0.010000000000000009 in binary floating point, which
      // read as "outside a 0.01 tolerance" before the comparison allowed a few
      // units of rounding error.
      const config: DiffConfig = { ...defaultConfig, numericTolerance: 0.01 };
      expect(valuesAreEqual("1.01", "1.00", numericColumn, config)).toBe(true);
      const tenth: DiffConfig = { ...defaultConfig, numericTolerance: 0.1 };
      expect(valuesAreEqual("1000000.1", "1000000", numericColumn, tenth)).toBe(true);
    });

    it("still flags a difference just past the tolerance", () => {
      const config: DiffConfig = { ...defaultConfig, numericTolerance: 0.01 };
      expect(valuesAreEqual("1.02", "1.00", numericColumn, config)).toBe(false);
      expect(valuesAreEqual("1.0101", "1.00", numericColumn, config)).toBe(false);
    });

    it("does not read a whitespace-only or currency-only cell as zero", () => {
      expect(valuesAreEqual("   ", "0", numericColumn, defaultConfig)).toBe(false);
      expect(valuesAreEqual("$", 0, numericColumn, defaultConfig)).toBe(false);
    });

    it("does not read hex or Infinity text as a number", () => {
      expect(valuesAreEqual("0x10", "16", numericColumn, defaultConfig)).toBe(false);
      expect(valuesAreEqual("Infinity", "Infinity", numericColumn, defaultConfig)).toBe(true);
      expect(normalizeValue("0x10", numericColumn, defaultConfig)).toBe("0x10");
    });

    it("still reads exponent notation and a leading plus sign", () => {
      expect(valuesAreEqual("1.5e3", "1500", numericColumn, defaultConfig)).toBe(true);
      expect(valuesAreEqual("+12", "12", numericColumn, defaultConfig)).toBe(true);
    });

    it("flags 16-digit integers one apart in exact mode", () => {
      // Rounding slack scaled to the operands once let these compare equal.
      expect(valuesAreEqual("1234567890123456", "1234567890123457", numericColumn, defaultConfig)).toBe(false);
      expect(valuesAreEqual(1234567890123456, 1234567890123457, numericColumn, defaultConfig)).toBe(false);
    });

    it("applies the tolerance boundary the same way for negative values in either order", () => {
      const config: DiffConfig = { ...defaultConfig, numericTolerance: 0.01 };
      expect(valuesAreEqual("-1.00", "-1.01", numericColumn, config)).toBe(true);
      expect(valuesAreEqual("-1.01", "-1.00", numericColumn, config)).toBe(true);
      expect(valuesAreEqual("-1.00", "-1.02", numericColumn, config)).toBe(false);
    });

    it("treats a thousands-grouped number as equal to its bare form", () => {
      expect(valuesAreEqual("1,000", "1000", numericColumn, defaultConfig)).toBe(true);
    });

    it("does not treat a malformed-comma value as equal to its digits-only form", () => {
      // "1,2,3" is not 123; stripping every comma would have falsely matched.
      expect(valuesAreEqual("1,2,3", "123", numericColumn, defaultConfig)).toBe(false);
    });
  });

  describe("AE2: leading zeros behavior", () => {
    it("treats '007891' and '7891' as NOT equal in text column with format '@'", () => {
      expect(valuesAreEqual("007891", "7891", textFormattedColumn, defaultConfig)).toBe(false);
    });

    it("treats '007891' and '7891' as equal in numeric column", () => {
      expect(valuesAreEqual("007891", "7891", numericColumn, defaultConfig)).toBe(true);
    });
  });

  describe("AE3: date normalization", () => {
    it("treats '2024-01-15' and '01/15/2024' as equal in date column", () => {
      expect(valuesAreEqual("2024-01-15", "01/15/2024", dateColumn, defaultConfig)).toBe(true);
    });

    it("treats 'Jan 15, 2024' and '2024-01-15' as equal", () => {
      expect(valuesAreEqual("Jan 15, 2024", "2024-01-15", dateColumn, defaultConfig)).toBe(true);
    });
  });

  describe("whitespace normalization", () => {
    it("treats '  hello   world  ' and 'hello world' as equal", () => {
      expect(valuesAreEqual("  hello   world  ", "hello world", textColumn, defaultConfig)).toBe(
        true
      );
    });
  });

  describe("case sensitivity", () => {
    it("treats 'Active' and 'active' as equal when caseSensitive is false", () => {
      expect(valuesAreEqual("Active", "active", textColumn, caseInsensitiveConfig)).toBe(true);
    });

    it("treats 'Active' and 'active' as NOT equal when caseSensitive is true", () => {
      expect(valuesAreEqual("Active", "active", textColumn, defaultConfig)).toBe(false);
    });
  });

  describe("null/undefined/empty equivalence", () => {
    it("treats null and undefined as equal", () => {
      expect(valuesAreEqual(null, undefined, textColumn, defaultConfig)).toBe(true);
    });

    it("treats null and empty string as equal", () => {
      expect(valuesAreEqual(null, "", textColumn, defaultConfig)).toBe(true);
    });

    it("treats undefined and empty string as equal", () => {
      expect(valuesAreEqual(undefined, "", textColumn, defaultConfig)).toBe(true);
    });

    it("treats empty and non-empty as NOT equal", () => {
      expect(valuesAreEqual(null, "hello", textColumn, defaultConfig)).toBe(false);
    });
  });

  describe("Excel date serial", () => {
    it("treats serial 45306 and '2024-01-15' as equal in date column", () => {
      expect(valuesAreEqual(45306, "2024-01-15", dateColumn, defaultConfig)).toBe(true);
    });
  });
});

// SheetJS anchors ISO dates at UTC midnight and slash dates at local midnight.
// Run each anchoring under a zone east and west of UTC; process.env.TZ takes
// effect at runtime in Node, so each case sets it and restores it after.
describe("Date objects keep their calendar day in any timezone (PLAN task 9)", () => {
  const zones = ["Asia/Tokyo", "America/New_York", "UTC", "Pacific/Kiritimati", "Pacific/Pago_Pago"];
  for (const tz of zones) {
    it(`local-midnight and UTC-midnight Jan 15 both give 2024-01-15 under ${tz}`, () => {
      const saved = process.env.TZ;
      process.env.TZ = tz;
      try {
        const localMidnight = new Date(2024, 0, 15);
        const utcMidnight = new Date(Date.UTC(2024, 0, 15));
        expect(normalizeValue(localMidnight, dateColumn, defaultConfig)).toBe("2024-01-15");
        expect(normalizeValue(utcMidnight, dateColumn, defaultConfig)).toBe("2024-01-15");
      } finally {
        process.env.TZ = saved;
      }
    });
  }
});
