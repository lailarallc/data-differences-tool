import { useCallback, useEffect, useState } from "react";
import { FileUpload } from "@/components/FileUpload";
import { ColumnPicker } from "@/components/ColumnPicker";
import { DiffReport } from "@/components/DiffReport";
import { DoubleEntryReport } from "@/components/DoubleEntryReport";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useDiffWorkflow } from "@/hooks/use-diff-workflow";
import { escapeCsvField, triggerDownload } from "@/lib/export";
import {
  VERSIONS_BEFORE,
  VERSIONS_AFTER,
  VERSIONS_CONFIG,
  ENTRY_FIRST,
  ENTRY_SECOND,
  ENTRY_CONFIG,
} from "@/lib/sample-pairs";
import type { ParsedFile } from "@/types";

type Mode = "versions" | "entry";

const MODES: { id: Mode; label: string }[] = [
  { id: "versions", label: "Compare Two Versions" },
  { id: "entry", label: "Double-Entry Check" },
];

const SAMPLE = {
  versions: { a: VERSIONS_BEFORE, b: VERSIONS_AFTER, config: VERSIONS_CONFIG },
  entry: { a: ENTRY_FIRST, b: ENTRY_SECOND, config: ENTRY_CONFIG },
} as const;

function downloadSample(file: ParsedFile) {
  const cols = file.columns.map((c) => c.name);
  const lines = [cols, ...file.rows.map((r) => cols.map((c) => String(r[c] ?? "")))].map((r) =>
    r.map(escapeCsvField).join(",")
  );
  triggerDownload(new Blob([lines.join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" }), file.fileName);
}

export default function App() {
  const { state, setFileA, setFileB, startCompare, loadPair, setError, reset } = useDiffWorkflow();
  const [mode, setMode] = useState<Mode>("versions");
  // True while the files on screen are the built-in sample. The page opens on it.
  const [sample, setSample] = useState(true);

  const loadSample = useCallback(
    (m: Mode) => {
      setMode(m);
      setSample(true);
      loadPair(SAMPLE[m].a, SAMPLE[m].b, SAMPLE[m].config);
    },
    [loadPair]
  );

  useEffect(() => {
    loadSample("versions");
  }, [loadSample]);

  function useOwnFiles() {
    setSample(false);
    reset();
  }
  function switchMode(m: Mode) {
    if (m === mode) return;
    // A sample on screen follows the mode; the visitor's own files are cleared.
    if (sample) loadSample(m);
    else {
      setMode(m);
      reset();
    }
  }

  const entry = mode === "entry";
  const showingSample = sample && state.step === "results";
  const pair = SAMPLE[mode];

  return (
    <ErrorBoundary>
    <div className="flex min-h-screen flex-col bg-background text-text-primary">
      <div className="border-b border-border">
        <div className="mx-auto flex max-w-[900px] items-center justify-between gap-4 px-6 py-5">
          <a href="https://lailarallc.com" target="_blank" rel="noopener noreferrer" className="font-serif text-xl font-semibold text-heading no-underline">
            Lailara LLC
          </a>
          <span className="text-right text-xs font-semibold uppercase tracking-wide text-text-secondary">Data Differences</span>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[900px] flex-1 px-6 py-10">
        <div role="tablist" aria-label="What to compare" className="mb-8 flex flex-wrap gap-x-6 gap-y-1 border-b border-border">
          {MODES.map((m) => (
            <button
              key={m.id}
              role="tab"
              aria-selected={mode === m.id}
              onClick={() => switchMode(m.id)}
              className={`-mb-px min-h-11 border-b-2 px-0.5 text-sm ${
                mode === m.id ? "border-green font-semibold text-heading" : "border-transparent text-text-secondary hover:text-green"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <header className="mb-10">
          {showingSample ? (
            <>
              <p className="text-xs font-semibold uppercase tracking-wide text-green">
                {entry ? "Double-Entry Check · Sample Batch" : "Data Differences · Sample Pair"}
              </p>
              <h1 className="mt-2 font-serif text-3xl font-semibold leading-tight text-heading">
                {entry
                  ? "The two people keying this sample disagree on 5 of 92 fields."
                  : "One invoice in this sample moved by $11,160."}
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-text-secondary">
                <span className="mr-1.5 rounded-sm border border-green px-1.5 text-xs font-semibold uppercase tracking-wide text-green">Counted</span>
                {entry
                  ? "from the two sample entries: 23 claims keyed by both people, four fields on each."
                  : "from the two sample files: the amount on INV-2031 reads $1,240.00 in the first export and $12,400.00 in the second."}
              </p>
              <p className="mt-3 text-base leading-relaxed text-text-primary">
                {entry
                  ? "I wrote one batch of 24 paper claims keyed twice, and put five keying slips and one skipped claim into the second entry. The check lists the records to pull. It does not guess which entry is right."
                  : "I wrote two exports of one open-invoice list, a week apart, and changed 15 rows between them. One change is a decimal point I moved on purpose. The largest dollar change comes first, so a 50-cent change does not sit above an $11,160 one."}
              </p>
              <p className="mt-3 text-sm text-text-secondary">
                {entry
                  ? "Every payee and claim in the sample is invented, and the entries are a synthetic dataset."
                  : "Every vendor and invoice in the sample is invented, and the files are a synthetic dataset."}
              </p>
              <button
                onClick={useOwnFiles}
                className="mt-5 rounded-sm bg-green px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-green-hover"
              >
                Check Your Own Files
              </button>
            </>
          ) : (
            <>
              <h1 className="font-serif text-3xl font-semibold tracking-tight text-heading">
                {entry ? "Double-Entry Check" : "Data Differences Tool"}
              </h1>
              <p className="mt-2 text-lg text-text-secondary">
                {entry
                  ? "See where two people keying the same batch disagree."
                  : "See exactly what changed between two versions of a spreadsheet."}
              </p>
              {state.step === "idle" && (
                <>
                  <p className="mt-3 text-sm text-text-secondary">
                    {entry
                      ? "Drop in the two entries of one batch. The check matches the records by their ID, compares every field, and lists the records where the entries disagree, so someone can pull the source document. CSV and XLSX up to 50 MB. The files stay in your browser."
                      : "Month-end exports, vendor price lists, headcount files: compare the old and new version without reading thousands of rows by eye. The tool finds the key column, compares every row, and shows what was added, removed or changed, largest amount first. CSV and XLSX up to 50 MB. The files stay in your browser."}
                  </p>
                  <button onClick={() => loadSample(mode)} className="mt-3 text-sm text-navy underline">
                    Load the sample
                  </button>
                </>
              )}
            </>
          )}
        </header>

        <main className="space-y-8">
          {state.step !== "results" && state.step !== "computing" && (
            <div className="flex flex-col gap-4 sm:flex-row">
              <FileUpload
                label={entry ? "First Entry" : "File A (Before)"}
                file={state.fileA}
                onParsed={setFileA}
                onError={setError}
              />
              <FileUpload
                label={entry ? "Second Entry" : "File B (After)"}
                file={state.fileB}
                onParsed={setFileB}
                onError={setError}
              />
            </div>
          )}

          {state.step === "files-uploaded" && state.fileA && state.fileB && (
            <ColumnPicker
              fileA={state.fileA}
              fileB={state.fileB}
              onCompare={startCompare}
            />
          )}

          {state.step === "computing" && (
            <div className="py-8 text-center">
              <p className="text-text-secondary">Computing differences...</p>
            </div>
          )}

          {state.step === "results" && state.result && state.fileA && state.fileB && (
            entry ? (
              <DoubleEntryReport result={state.result} first={state.fileA} second={state.fileB} onStartOver={useOwnFiles} />
            ) : (
              <DiffReport result={state.result} fileA={state.fileA} fileB={state.fileB} dollars={sample} onStartOver={useOwnFiles} />
            )
          )}

          {state.step === "error" && state.error && (
            <div className="rounded-sm border border-red/30 bg-red-surface p-4">
              <p className="text-sm text-red">{state.error}</p>
              <button
                onClick={useOwnFiles}
                className="mt-2 text-sm text-navy underline"
              >
                Start over
              </button>
            </div>
          )}

          <section className="rounded-sm border border-border bg-blue-tint p-6">
            <p className="text-base leading-relaxed text-text-primary">
              Have two files that should agree and do not? Describe it in writing. I reply within one business day.
            </p>
            <a href="https://lailarallc.com/contact" className="mt-2 inline-block text-sm font-semibold text-navy underline">
              Write to Lailara LLC
            </a>
          </section>

          <section aria-labelledby="check-title" className="border-t border-border pt-8">
            <h2 id="check-title" className="font-serif text-xl font-semibold text-heading">How to Check These Figures</h2>
            <ol className="mt-4 list-decimal space-y-3 pl-5 text-base leading-relaxed text-text-primary">
              <li>
                <span className="font-semibold">Take the sample files.</span> They are the same rows the page reads.
                <span className="mt-2 flex flex-wrap gap-2">
                  <button onClick={() => downloadSample(pair.a)} className="rounded-sm border border-navy px-3 py-1.5 text-sm font-semibold text-navy transition-colors hover:bg-navy hover:text-white">
                    {entry ? "Download the First Entry" : "Download the First Export"}
                  </button>
                  <button onClick={() => downloadSample(pair.b)} className="rounded-sm border border-navy px-3 py-1.5 text-sm font-semibold text-navy transition-colors hover:bg-navy hover:text-white">
                    {entry ? "Download the Second Entry" : "Download the Second Export"}
                  </button>
                </span>
              </li>
              {entry ? (
                <>
                  <li>
                    <span className="font-semibold">Count the fields.</span> 24 claims are in the first entry and 23 in the second, so 23 were keyed by both. Each has four fields besides the claim ID. 23 times 4 is 92.
                  </li>
                  <li>
                    <span className="font-semibold">Find the five.</span> Open both files side by side and look at CLM-5104, CLM-5109, CLM-5113 and CLM-5121. CLM-5104 differs in two fields and the others in one each.
                  </li>
                </>
              ) : (
                <>
                  <li>
                    <span className="font-semibold">Find the invoice.</span> Open both files and look at INV-2031. The amount is 1240.00 in the first and 12400.00 in the second. The difference is 11,160.00.
                  </li>
                  <li>
                    <span className="font-semibold">Add the list.</span> The ten ranked changes add up to $25,650.65 when rises and falls are counted alike. Five more changed rows differ in status or due date only, so they carry no dollar change.
                  </li>
                </>
              )}
              <li>
                <span className="font-semibold">Take the code.</span> The comparison, the samples and the tests that lock these figures are in the{" "}
                <a href="https://github.com/lailarallc/data-differences-tool" target="_blank" rel="noopener noreferrer" className="text-navy underline">
                  public repository
                </a>
                . Nothing you drop on this page is uploaded.
              </li>
            </ol>
          </section>
        </main>
      </div>

      <footer className="bg-forest">
        <div className="mx-auto max-w-[900px] px-6 py-8 text-sm text-white/80">
          <p>
            Built by{" "}
            <a href="https://lailarallc.com" className="text-white underline" target="_blank" rel="noopener noreferrer">
              Lailara LLC
            </a>
            : data operations, data and process hygiene, and business intelligence.
          </p>
          <p className="mt-2 text-white/60">
            The sample vendors, payees, invoices and claims are invented, and the sample files are a synthetic dataset. Your files are read in your browser and sent nowhere.
          </p>
        </div>
      </footer>
    </div>
    </ErrorBoundary>
  );
}
