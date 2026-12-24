import { useMemo, useState } from "react";
import type { DiffResult, ParsedFile } from "@/types";
import { doubleEntryStats } from "@/lib/double-entry";
import { formatCellValue } from "@/lib/display";
import { useIsPhone } from "@/hooks/use-is-phone";
import { DownloadOptions } from "./DownloadOptions";

interface DoubleEntryReportProps {
  result: DiffResult;
  first: ParsedFile;
  second: ParsedFile;
  onStartOver: () => void;
}

const PHONE_ROWS = 3;
const WIDE_ROWS = 25;

export function DoubleEntryReport({ result, first, second, onStartOver }: DoubleEntryReportProps) {
  const s = useMemo(() => doubleEntryStats(result, first, second), [result, first, second]);
  const [showAll, setShowAll] = useState(false);
  const phone = useIsPhone();
  const keyOf = (kv: Record<string, unknown>) => result.keyColumnsUsed.map((k) => formatCellValue(kv[k])).join(", ");
  const pct = s.fieldsCompared ? (100 * (s.fieldsCompared - s.fieldsDisagree)) / s.fieldsCompared : 100;
  const limit = showAll ? Infinity : phone ? PHONE_ROWS : WIDE_ROWS;
  const shown = s.disagreements.slice(0, limit);
  const oneSided = [
    ...s.onlyFirstRows.map((r) => ({ r, where: "Keyed in the first entry only" })),
    ...s.onlySecondRows.map((r) => ({ r, where: "Keyed in the second entry only" })),
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="font-serif text-xl font-semibold text-heading">Double-Entry Results</h2>
        <button
          onClick={onStartOver}
          className="rounded-sm border border-border px-3 py-1.5 text-sm text-text-primary transition-colors hover:border-navy hover:text-navy"
        >
          Start Over
        </button>
      </div>

      {result.warnings.length > 0 && (
        <div className="rounded-sm border border-berry/30 bg-berry-tint p-4">
          {result.warnings.map((w, i) => (
            <p key={i} className="text-sm text-berry-dark">{w}</p>
          ))}
        </div>
      )}

      <div className="rounded-sm border border-border bg-surface p-6">
        <p className="text-base leading-relaxed text-text-primary">
          The two entries agree on {s.agreeRecords.toLocaleString("en-US")} of {s.inBoth.toLocaleString("en-US")} records keyed by both.
          {" "}{s.fieldsDisagree.toLocaleString("en-US")} of {s.fieldsCompared.toLocaleString("en-US")} fields disagree, so{" "}
          {pct.toFixed(1)}% of fields match. Matched by <span className="font-medium">{result.keyColumnsUsed.join(", ")}</span>.
        </p>
        <div className="mt-4 flex flex-wrap gap-4 text-sm">
          <Stat label="Records agree" value={s.agreeRecords} color="text-green" />
          <Stat label="Records to check" value={s.disagreeRecords} color="text-berry-dark" />
          <Stat label="First entry only" value={s.onlyFirst} color="text-text-secondary" />
          <Stat label="Second entry only" value={s.onlySecond} color="text-text-secondary" />
        </div>
        <p className="mt-3 text-sm text-text-secondary">
          A disagreement does not say which entry is right. It says which records need the source document pulled.
        </p>
      </div>

      {s.byField.length > 0 && (
        <div className="rounded-sm border border-border bg-surface p-6">
          <h3 className="mb-3 font-serif text-lg font-semibold text-heading">Where the Entries Disagree</h3>
          <ul className="space-y-1 text-sm">
            {s.byField.map((f) => (
              <li key={f.column} className="flex items-baseline justify-between gap-4 border-b border-border py-1">
                <span className="font-medium text-text-primary">{f.column}</span>
                <span className="tabular-nums text-text-secondary">
                  {f.count} field{f.count === 1 ? "" : "s"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {s.disagreements.length > 0 && (
        <div className="rounded-sm border border-border bg-surface p-6">
          <h3 className="mb-3 font-serif text-lg font-semibold text-heading">
            Records to Check Against the Source ({s.disagreements.length})
          </h3>
          <div className="space-y-4">
            {shown.map((row, i) => (
              <div key={i} className="border-l-3 border-berry pl-3">
                <p className="text-sm font-medium text-text-primary">{keyOf(row.keyValues)}</p>
                <table className="mt-1 w-full table-fixed text-sm">
                  <thead>
                    <tr className="text-left text-xs text-text-secondary">
                      <th className="w-1/3 pb-1 pr-3 font-normal">Field</th>
                      <th className="w-1/3 pb-1 pr-3 font-normal">First entry</th>
                      <th className="w-1/3 pb-1 font-normal">Second entry</th>
                    </tr>
                  </thead>
                  <tbody>
                    {row.changes.map((cell, ci) => (
                      <tr key={ci} className="align-top">
                        <td className="break-words py-0.5 pr-3 text-text-primary">{cell.column}</td>
                        <td className="break-words py-0.5 pr-3 font-medium text-heading">{formatCellValue(cell.oldValue)}</td>
                        <td className="break-words py-0.5 font-medium text-heading">{formatCellValue(cell.newValue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
          {s.disagreements.length > shown.length && (
            <button
              onClick={() => setShowAll(true)}
              className="mt-4 w-full rounded-sm border border-navy px-3 py-2 text-sm font-semibold text-navy transition-colors hover:bg-navy hover:text-white sm:w-auto"
            >
              Show all {s.disagreements.length} records
            </button>
          )}
        </div>
      )}

      {oneSided.length > 0 && (
        <div className="rounded-sm border border-border bg-surface p-6">
          <h3 className="mb-3 font-serif text-lg font-semibold text-heading">Keyed Once Only ({oneSided.length})</h3>
          <ul className="space-y-1 text-sm">
            {oneSided.slice(0, 50).map(({ r, where }, i) => (
              <li key={i} className="border-l border-navy pl-3 text-text-primary">
                <span className="font-medium">{keyOf(r.keyValues)}</span>
                <span className="ml-2 text-text-secondary">{where}</span>
              </li>
            ))}
          </ul>
          {oneSided.length > 50 && (
            <p className="mt-2 text-sm text-text-secondary">The first 50 are shown. The download lists every one.</p>
          )}
        </div>
      )}

      <DownloadOptions result={result} />
    </div>
  );
}

function Stat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <span className={`font-semibold ${color}`}>{value.toLocaleString("en-US")}</span>
      <span className="text-text-secondary">{label}</span>
    </div>
  );
}
