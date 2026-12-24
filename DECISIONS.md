# data-differences-tool — Decisions Log

Permanent record of choices that should survive session turnover.
If a decision is reversed, strike it through and add the replacement
below — don't delete.

---

## Format

Each entry:
- **Date** — when decided
- **Decision** — one sentence, imperative voice
- **Why** — the reasoning, including what was tried and rejected
- **Scope** — what this applies to (file, chunk, deliverable, or "global")
- **Do not** — explicit anti-instructions, if any

---

## Architecture & Pipeline

### 2026-05-16 — Build as a web app, not a CLI tool
- **Why:** Target users (analysts, consultants, ops, finance) won't open a terminal. Adoption requires zero-friction browser access.
- **Scope:** Global
- **Do not:** Build a CLI-first tool with a web wrapper bolted on later.

### 2026-05-16 — React 19 + Vite + Tailwind v4 + Cloudflare Pages
- **Why:** Modern stack, fast builds, zero-config Tailwind v4, Pages gives free hosting with no traffic-based billing.
- **Scope:** Global
- **Do not:** Add Next.js or server-side rendering — this is a pure SPA.

### 2026-05-16 — SheetJS for reading, ExcelJS for writing
- **Why:** SheetJS free reads CSV/XLSX well but can't style output cells. ExcelJS provides cell highlighting (green/red/yellow) needed for usable Excel downloads.
- **Scope:** File parsing + export modules

### 2026-05-16 — Custom diff engine over daff library
- **Why:** Need full control over normalization pipeline (numeric tolerance, date unification, leading zeros). daff doesn't support configurable tolerant matching.
- **Scope:** `src/lib/differ.ts`

### 2026-05-16 — Levenshtein + Jaccard for column rename detection
- **Why:** Pure name similarity misses renames when names change significantly (employee_name → emp_name). Content similarity (60% weight) catches renames based on overlapping values.
- **Scope:** `src/lib/column-detector.ts`
- **Threshold:** combined score > 0.7 (40% name + 60% content)

### 2026-05-16 — Self-host fonts via @fontsource-variable packages
- **Why:** Lailara design system requires self-hosted fonts (no CDN). Fontsource bundles woff2 into the build output, one import per font, variable font support built in.
- **Scope:** All Lailara projects needing Playfair Display or Source Sans 3
- **Do not:** Use Google Fonts CDN links or manually manage woff2 files when fontsource packages exist

### 2026-05-16 — Use discriminated unions for RowChange types, not optional properties
- **Why:** Optional `changes` property on a shared interface allowed unsafe access without narrowing. Discriminated union (AddedRow | RemovedRow | ModifiedRow) makes the compiler enforce correct property access per type.
- **Scope:** `src/types/index.ts`, any code consuming RowChange
- **Do not:** Add new row-change variants as optional properties on a base interface.

### 2026-05-22 — Use UTC methods for Date normalization, keep cellDates: true
- **Why:** SheetJS parses dates inconsistently (ISO→UTC, slash→local). UTC methods give correct calendar date for the common case. Disabling cellDates would require detecting date columns from format strings (added complexity) and leaves CSV dates as unparsed strings that miss the date normalizer.
- **Scope:** `src/lib/normalizer.ts` and `src/lib/parser.ts`
- **Do not:** Switch to local time methods or disable `cellDates` without handling the column detection gap.

### 2026-05-22 — Lazy-load SheetJS and ExcelJS via dynamic import()
- **Why:** Both libraries are 400KB–940KB. Static imports produced a 1.5MB initial bundle. Dynamic imports reduce the shell to 297KB — the app loads instantly and heavy parsing/export code loads on first use.
- **Scope:** `src/lib/parser.ts`, `src/lib/export.ts`
- **Do not:** Move these back to static imports without a compelling reason (e.g., if bundle analysis shows the lazy loading adds meaningful latency to the first file upload).

### ~~2026-05-22 — Accept SheetJS (xlsx) npm vulnerabilities for v1~~ (superseded 2026-12-21)
- **Why:** The community edition on npm is abandoned with no fix. Replacing it requires a significant refactor (it handles CSV parsing, XLSX parsing, column type detection, date conversion). The vulnerabilities (prototype pollution, ReDoS) are client-side only — blast radius is the uploading user's own browser tab. Users upload their own files, so the attack vector requires self-exploitation or social engineering.
- **Scope:** `src/lib/parser.ts`, dependency `xlsx`
- **Do not:** Dismiss this permanently. Revisit when ExcelJS adds CSV reading support or a maintained SheetJS fork emerges.

### 2026-07-27 — Deploy via `git push` (GitHub Actions), not local wrangler
- **Why:** `.github/workflows/deploy.yml` builds and deploys to Cloudflare Pages on every push to `main` (paths-ignore for `*.md`/`docs/**`), using `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID` GitHub secrets. Running `npm run deploy` locally through a non-interactive agent shell fails — wrangler demands an API token it can't obtain without an interactive login. Push is the canonical, reproducible deploy path and needs no local Cloudflare auth.
- **Scope:** Deployment / release
- **Do not:** Run `npx wrangler pages deploy` from the agent's non-interactive shell expecting it to work. To deploy, push code changes to `main` and let CI ship it. (A `.md`-only push won't trigger a deploy — that's intended.)

### 2026-07-28 — Keep the deploy workflow on Node-24-native action versions
- **Why:** `actions/checkout@v4` and `actions/setup-node@v4` target Node 20, which GitHub force-runs on Node 24 and annotates as deprecated on every deploy. v5 of both targets Node 24 directly. Build Node moved 22 → 24 in the same pass so CI matches the local toolchain; the bundle hash was byte-identical, so the runtime change is invisible to what ships.
- **Scope:** `.github/workflows/deploy.yml`
- **Do not:** Pin actions back to v4 to silence an unrelated failure — the Node 20 deprecation returns with it.

### 2026-07-28 — Display formatting is a separate concern from normalization
- **Why:** `formatCellValue` (`src/lib/display.ts`) decides how one value *looks*; `normalizeValue` (`src/lib/normalizer.ts`) decides whether two values are *equal*. They must stay separate. If display reused the normalizer, the "formatting normalized" tag would point at a difference the reader can no longer see on screen — the tool would show two identical-looking cells and claim one was reformatted. `formatCellValue` is deliberately narrow: it converts `Date` objects to `YYYY-MM-DD` (or `YYYY-MM-DD HH:mm:ss` when a time is present) and passes everything else through as `String(value ?? "")`.
- **Scope:** `src/lib/display.ts`, and its three call sites — `RowChanges.tsx`, `export.ts`, `summary-generator.ts`
- **Do not:** Normalize values for display, or route display text through the normalizer. Two distinct instants must never render as the same string (that is why the time component is preserved rather than truncated).

---

## Data & Schema

[Decisions about data sources, schemas, transformations]

### 2026-07-31 — Numeric commas are stripped only when they are valid thousands separators
- **Why:** `normalizeNumeric` and `valuesAreEqual` both removed every comma unconditionally, so `1,2,3` collapsed to `123` and compared equal to an unrelated `123` (and `1,23` to `123`) — a silent false "unchanged" in the core equality path. A value whose commas are not a valid thousands grouping now keeps them, so `Number()` yields `NaN` and it is compared as text instead of a fabricated number. Legitimate grouped numbers (`1,000`, `1,234,567.89`, `-1,000`, `$1,000`) are unaffected. Both call sites share one helper (`stripNumericFormatting`) so the two numeric paths cannot drift.
- **Scope:** `src/lib/normalizer.ts` — `normalizeNumeric`, `valuesAreEqual`, `stripNumericFormatting`
- **Do not:** Reintroduce an unconditional `.replace(/,/g, "")` on numeric input, or fix one of the two numeric paths without the other — they must agree or equal numbers report as changed (and vice-versa).

### 2026-12-16 — Compare a column by a type both files agree on
- **Why:** Each file's column type comes from its own cells, and a CSV reads every cell as text while an XLSX reads dates and numbers natively. The differ used File A's type for values and each file's own type for keys, so a CSV-vs-XLSX comparison gave different answers depending on upload order, and a date key typed differently in each file matched no rows. When one side is text or empty and the other is a date or number, the pair is compared as the specific type; the date and number normalizers fall back to text for values they cannot read. A text-formatted ("@") column on either side is compared as text, because its leading zeros are data. Number-vs-date pairs keep File A's type (unresolved: resolving to date would read real numbers as Excel serials).
- **Scope:** `src/lib/differ.ts` `resolveComparisonMeta`, used for every compared column pair (matched and renamed) and every key column in both files' row indexes.
- **Do not:** Pick a column's comparison type from one file alone at any of the three call sites (value comparison, File A key index, File B key index); all three take the type from `resolveComparisonMeta`.

### 2026-12-16 — Accept leading-zero text keys collapsing against a numeric key column (batch safe default)
- **Why:** Review finding (P2, anchor 50): once a text key column is compared as a number because the other file's key column is numeric, "007" and "7" in the text file become one key and both rows drop into the excluded-row count. The other file has already lost the zeros (it stores numbers), so matching "007" to 7 is the likelier intent, and the excluded count discloses the collapse. A text-formatted ("@") column is exempt. Recorded for review, not changed.
- **Scope:** `src/lib/differ.ts` key building
- **Do not:** none

### 2026-12-16 — Numeric tolerance allows rounding slack capped at a millionth of the tolerance
- **Why:** 1.01 - 1.00 is 0.010000000000000009, so a difference equal to the 0.01 tolerance read as outside it. A slack of 4 units of rounding error scaled to the operands fixes that, but uncapped it reached about 1.1 at 1.2e15 and made 16-digit IDs one apart compare equal in exact mode (review P1). The cap keeps exact mode exact.
- **Scope:** `src/lib/normalizer.ts` `valuesAreEqual`
- **Do not:** Scale the slack by operand magnitude without the tolerance-relative cap.

### 2026-12-16 — A cell is a number only when it is plain decimal or exponent notation
- **Why:** `Number()` reads "" and whitespace as 0, "0x10" as 16 and "Infinity" as a number. With text columns now compared as numbers against a numeric column, a blank-looking or code-like cell compared equal to a number it does not represent. Both numeric paths share `parseNumeric`.
- **Scope:** `src/lib/normalizer.ts` `normalizeNumeric`, `valuesAreEqual`
- **Do not:** Call `Number()` on cell text in either numeric path without the `PLAIN_NUMBER` check.

---

## Visualization

[Chart conventions, palette decisions, interactivity choices]

### 2026-07-31 — Semantic result colors use text-grade DS steps, not the data-fill defaults
- **Why:** The Added/Modified/Removed numbers render as *text*, but the tokens used the design system's data-fill defaults — green Hong Kong-35 `#158f75` (3.6:1 on the warm canvas) and amber Singapore-55 `#ee8a2a` (2.3:1), both failing WCAG AA on a finance-facing report where the numbers are the message. Stepped each to the darkest text-grade stop in its own DS family that clears AA: green → HK-25 `#0e6e5a` (5.5:1), amber → SG-35 `#a05a1a` (4.7:1). Red-42 `#cc100a` already passed (5.1:1) and was left. All are documented DS steps — no palette invented.
- **Scope:** `src/index.css` `--color-green` / `--color-amber`; any future semantic status color used as text
- **Do not:** Use a DS data-fill default step (e.g. `-35`/`-55`) as text on the warm canvas or the `#f2f2f2` card without checking it clears 4.5:1; step down to the family's text-grade stop instead.

---

## Output Formats

### 2026-07-28 — The download must disclose everything the screen discloses
- **Why:** The Excel Summary sheet writes `generateSummary()` verbatim, so any dishonest verdict on screen shipped in the downloadable report too — that is how the false "Files are identical" sentence reached Excel. When the UI gained a "formatting normalized" tag, both exports gained a `Normalized` column in the same commit so the artifact a CFO opens says what the browser said.
- **Scope:** `src/lib/export.ts`, `src/components/`
- **Do not:** Add a caveat, warning, or qualifier to the UI without checking whether the Excel and CSV exports carry it too.

### 2026-12-16 — The Excel summary records the comparison settings
- **Why:** The tolerance control (added in #2) changes what counts as a difference, and the workbook outlives the screen it came from. The Summary sheet lists "Numeric tolerance" ("Exact" at or below `DEFAULT_NUMERIC_TOLERANCE`) and "Case-sensitive". The screen and the CSV export do not show them yet (deferred; the screen shows the controls the user just set, the CSV has no summary block).
- **Scope:** `src/lib/export.ts` `exportToExcel`
- **Do not:** none

---

## Writing & Voice

### 2026-07-28 — Prevention rules are scoped to the surface, not the repro
- **Why:** A rule written against the input that reproduced reads as complete and is not. The 2026-05-22 rule "default to UTC methods for date normalization" named the `Date`-object branch of `normalizeDate`; the string fallback in the same function violated it for fourteen months, with the doc sitting in `docs/solutions/` the whole time. A narrow rule is worse than no rule — it occupies the slot the correct rule would fill and tells every future reader the area is handled. Companion heuristic: when you find a guard, check what it doesn't guard, because its existence is what stopped the last person looking.
- **Scope:** Global — every Prevention section in `docs/solutions/`, every DECISIONS.md "Do not," and any review of a fix that landed where the bug was reported
- **Do not:** File a prevention rule that a reader could satisfy while leaving an identical defect three lines away. Name the function or surface and enumerate its branches — "every branch" without the list is an aspiration. Canonical statement lives at portfolio root, `C:\Users\mssha\projects\reference\prevention-rule-scoping.md`, because the rule governs every repo and a rule that governs twenty repos while living in one is the same defect it describes. Local pointer: `docs/solutions/conventions/prevention-rules-are-scoped-to-the-surface.md`.

### 2026-07-28 — Never tell the user the files are "identical"
- **Why:** Comparison is deliberately tolerant — whitespace, number formatting, and date formats are normalized away, rows are matched on key columns only, and duplicate/blank-key rows are excluded. The tool therefore cannot assert byte-identity, and "Files are identical. No differences found." was a claim it had no evidence for. Verdicts now state what was actually checked: "No material differences after tolerant matching." The same gate also reports column changes, which it previously ignored entirely.
- **Scope:** `src/lib/summary-generator.ts` and any future verdict text
- **Do not:** Reintroduce "identical," "no differences," or any absolute equality claim in a verdict. Scope every no-change sentence to what the comparison actually examined.

---

## Reversed / Superseded

When a decision is overturned:
1. Strike through the original entry above (don't delete)
2. Add a new entry below with the replacement decision
3. Note the link in both directions

This preserves the history of why something is the way it is.

### 2026-12-21 — SheetJS comes from the maker's own site, at 0.20.3
- **Supersedes:** 2026-05-22 "Accept SheetJS (xlsx) npm vulnerabilities for v1". A fixed version exists; it is only not on npm.
- **Decision:** `xlsx` installs from `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`, locked by hash in `package-lock.json`. Same as item-setup-form-preflight. `overrides` moves ExcelJS's old helpers (glob, unzipper, uuid) to fixed versions; ExcelJS ships the browser one pre-built file, so visitors get the same ExcelJS as before.
- **Checked:** Old and new builds in a real browser, two time zones: a 300-row workbook pair, a CSV pair, and empty, zero-byte, corrupt and junk files. Same page text, same downloaded Excel and CSV, same error messages.
- **Do not:** Change `xlsx` back to a plain version number; npm would fetch 0.18.5. `npm audit` and Dependabot don't watch this source, so check cdn.sheetjs.com by hand.

## 2026-12-23: 2027 refresh
- The page opens on a built-in sample pair, already compared. Two modes share one comparison: Compare Two Versions (changes ranked by the size of the change in an amount column, largest first) and Double-Entry Check (one batch keyed twice; lists the records to pull and does not say which entry is right).
- Ranking is offered only for columns both files share whose values read as plain amounts. It defaults to a column whose name says money; otherwise the reader picks. Dollar signs show on the sample only, because a visitor's column may not be dollars.
- The samples are invented and committed as plain rows in `src/lib/sample-pairs.ts`; `tests/lib/sample-pairs.test.ts` locks every figure the page states.
- Headings use Source Serif 4 at weight 600, self-hosted in `public/fonts` from lailara-frame 1.6.0. The `@fontsource-variable/playfair-display` package is no longer imported but is still in package.json: removing it means regenerating the lockfile, which needs the SheetJS host. Remove it at the next dependency update.
- "Double-entry" was read as double-keying verification. The handoff names the screen and does not define it.
