import type { DiffResult, ParsedFile } from "@/types";
import { DollarRank } from "./DollarRank";
import { DiffSummary } from "./DiffSummary";
import { ColumnChanges } from "./ColumnChanges";
import { RowChanges } from "./RowChanges";
import { DownloadOptions } from "./DownloadOptions";

interface DiffReportProps {
  result: DiffResult;
  fileA: ParsedFile;
  fileB: ParsedFile;
  /** True for the built-in sample, whose amounts are dollars. */
  dollars: boolean;
  onStartOver: () => void;
}

export function DiffReport({ result, fileA, fileB, dollars, onStartOver }: DiffReportProps) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="font-serif text-xl font-semibold text-heading">
          Comparison Results
        </h2>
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

      <DiffSummary result={result} />
      <DollarRank result={result} fileA={fileA} fileB={fileB} dollars={dollars} />
      <ColumnChanges changes={result.columnChanges} />
      <RowChanges changes={result.rowChanges} keyColumns={result.keyColumnsUsed} />
      <DownloadOptions result={result} />
    </div>
  );
}
