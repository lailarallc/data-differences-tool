import { useEffect, useMemo, useState } from "react";
import type { DiffResult, ParsedFile } from "@/types";
import { amountColumns, rankByAmount, formatAmount } from "@/lib/dollar-rank";
import { formatCellValue } from "@/lib/display";
import { useIsPhone } from "@/hooks/use-is-phone";

interface DollarRankProps {
  result: DiffResult;
  fileA: ParsedFile;
  fileB: ParsedFile;
  /** The built-in sample is in dollars, so its figures carry a dollar sign. */
  dollars: boolean;
}

const KIND = { added: "Added", removed: "Removed", modified: "Changed" } as const;
const PHONE_ROWS = 5;
const WIDE_ROWS = 25;

export function DollarRank({ result, fileA, fileB, dollars }: DollarRankProps) {
  const { columns, preferred } = useMemo(
    () => amountColumns(fileA, fileB, result.keyColumnsUsed),
    [fileA, fileB, result.keyColumnsUsed]
  );
  const [column, setColumn] = useState<string>(preferred ?? "");
  const [showAll, setShowAll] = useState(false);
  const phone = useIsPhone();

  useEffect(() => {
    setColumn(preferred ?? "");
    setShowAll(false);
  }, [preferred, result]);

  const rank = useMemo(
    () => (column ? rankByAmount(result, fileA, fileB, column) : null),
    [column, result, fileA, fileB]
  );

  if (columns.length === 0) return null;

  const unit = dollars ? "$" : "";
  const money = (n: number, signed = false) => {
    const t = formatAmount(n, signed);
    return /^[+-]/.test(t) ? `${t[0]}${unit}${t.slice(1)}` : `${unit}${t}`;
  };
  const limit = showAll ? Infinity : phone ? PHONE_ROWS : WIDE_ROWS;
  const rows = rank ? rank.ranked.slice(0, limit) : [];

  return (
    <div className="rounded-sm border border-border bg-surface p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h3 className="font-serif text-lg font-semibold text-heading">Largest Changes First</h3>
        <label className="flex items-center gap-2 text-sm text-text-secondary">
          Rank by
          <select
            aria-label="Column to rank by"
            value={column}
            onChange={(e) => {
              setColumn(e.target.value);
              setShowAll(false);
            }}
            className="rounded-sm border border-border bg-white px-2 py-1 text-sm text-text-primary"
          >
            <option value="">No ranking</option>
            {columns.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>

      {!rank && (
        <p className="mt-3 text-sm text-text-secondary">
          Pick a number column to list the rows by the size of the change in it.
        </p>
      )}

      {rank && rank.ranked.length === 0 && (
        <p className="mt-3 text-sm text-text-secondary">
          No row changed in {rank.column}. {rank.noAmountChange} changed row{rank.noAmountChange === 1 ? "" : "s"} differ in other columns only.
        </p>
      )}

      {rank && rank.ranked.length > 0 && (
        <>
          <p className="mt-3 text-sm leading-relaxed text-text-primary">
            {rank.ranked.length} row{rank.ranked.length === 1 ? "" : "s"} move {rank.column} by{" "}
            <span className="font-semibold">{money(rank.gross)}</span> in total, counting rises and falls alike. The column total moves by{" "}
            <span className="font-semibold">{money(rank.net, true)}</span>.
            {rank.noAmountChange > 0 && (
              <> {rank.noAmountChange} more changed row{rank.noAmountChange === 1 ? "" : "s"} differ in other columns only and {rank.noAmountChange === 1 ? "is" : "are"} listed further down.</>
            )}
          </p>
          <ol className="mt-4 divide-y divide-border border-y border-border">
            {rows.map((r, i) => (
              <li key={i} className="grid grid-cols-[1.75rem_1fr_auto] items-baseline gap-x-3 py-2 text-sm">
                <span className="text-text-secondary">{i + 1}</span>
                <span className="min-w-0 break-words">
                  <span className="font-medium text-text-primary">
                    {result.keyColumnsUsed.map((k) => formatCellValue(r.change.keyValues[k])).join(", ")}
                  </span>
                  <span className="ml-2 text-text-secondary">
                    {KIND[r.change.type]}
                    {r.change.type === "modified" && r.before !== null && r.after !== null && (
                      <>: {money(r.before)} to {money(r.after)}</>
                    )}
                  </span>
                </span>
                <span className={`text-right font-semibold tabular-nums ${r.delta > 0 ? "text-green" : "text-berry-dark"}`}>
                  {money(r.delta, true)}
                </span>
              </li>
            ))}
          </ol>
          {rank.ranked.length > rows.length && (
            <button
              onClick={() => setShowAll(true)}
              className="mt-3 w-full rounded-sm border border-navy px-3 py-2 text-sm font-semibold text-navy transition-colors hover:bg-navy hover:text-white sm:w-auto"
            >
              Show all {rank.ranked.length} rows
            </button>
          )}
        </>
      )}
    </div>
  );
}
