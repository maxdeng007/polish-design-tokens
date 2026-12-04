# Changelog

All notable changes to **polish** (`polish-design-tokens`) are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html):
new capabilities bump the minor version, fixes and polish bump the patch version,
and breaking behavior changes bump the major version.

**Core API frozen since v1.13.6.** The frozen core contract (init / seed /
confirm / scan / preflight / vocab / instructions return structures) is
documented in [docs/api-stability.md](docs/api-stability.md): only new fields
or subpaths may be added, existing return structures must not change.

**Deprecation policy:** any removal from the frozen core is announced at least
one minor version in advance. The field, function, or subpath stays present and
functional for that full minor cycle with a deprecation note, and the removal
lands only in a later release together with migration notes. Nothing is removed
silently in the same release that deprecates it.

## [Unreleased]

## [2.1.0] - 2026-12-04

**Non-breaking**

### Added

- **Seed reuses existing tokens** — when a literal already matches a root
  token of the same kind, `seed` maps it to that token (high confidence) and
  omits it from the generated `tokens.css`, while `tokens.seed.json` keeps the
  decision so `confirm` can replace the literal with `var(--existing)`.
  Dimension matches are kind-aware: an `18px` font-size literal no longer maps
  to `--radius: 18px`. Seed results now include `existingCount` and
  `newTokenCount` while `tokenCount` keeps its original meaning.
- **`seed --ignore`** — the CLI, Node API, and MCP `polish_seed` accept path
  fragments to exclude generated output or other directories from the scan.

### Fixed

- **Report toolbar responsiveness** — filter chips, counts, and action buttons
  now wrap instead of overlapping. On phone-sized screens the toolbar is no
  longer sticky and the action buttons stack full-width, so labels such as
  “Copy decisions.json” are not clipped.
- **Minified/vendor assets are skipped by default** — directory scans ignore
  `*.min.js`, `*.min.css`, `vendor`, `bower_components`, and common third-party
  directories, so vendored libraries no longer dominate literal clusters.
- **Seed next-step command uses the real output path** — when `--output` points
  elsewhere, the suggested `polish confirm` command now references the full
  `tokens.seed.json` path instead of a basename that only exists in another
  directory.

## [2.0.1] - 2026-12-03

**Non-breaking**

### Fixed

- **CLI argument handling** — `--output`, `--target`, and `--ignore` now accept
  both `--flag=value` and `--flag value` forms. Missing/invalid scan targets
  produce a concise error instead of an uncaught stack trace.
- **Dynamic token definitions** — unquoted `setProperty('--token', expression)`
  calls are recognized as declarations, so tokens set at runtime are no longer
  reported as dangling.
- **Namespace false positives** — intentional semantic families such as
  `--brand-*`, `--surface-*`, `--buy-*`, and `--sell-*` are no longer treated
  as competing namespaces. Only multiple unrecognized prefixes are flagged.
- **Literal-cluster report output** — candidates are grouped into compact,
  collapsible tables by kind and include file/line evidence instead of a long
  list of repetitive cards. CLI summaries now call them “token candidates”
  rather than generic findings.

### Documentation

- **README upgrade guide** — added a 1.x → 2.0 comparison, explicit
  canonical examples for CLI/Node/MCP, and corrected the MCP tool count to 12.

## [2.0.0] - 2026-12-03

**Breaking**

`polish fix`, `plan()`, and `runPipeline()` no longer auto-alias ambiguous
`duplicate-value` findings. A canonical token must be confirmed explicitly
through `--canonical`, an alias decision, the wizard, or the API/MCP
`canonical` option; without it, the duplicate remains a suggestion and no
patch is generated. Integrations that relied on the old first-declaration
behavior must pass an explicit canonical decision.

### Fixed

- **Generated reports no longer contaminate later audits** — every HTML report
  carries a generator marker, and the scanner skips both marked reports and the
  legacy `polish-report.html` filename. Reports now default to
  `./polish-report.html` in the current working directory instead of the
  audited target; `--output` can still place one anywhere.
- **CLI next steps are copy-paste runnable** — audit summaries emit the full
  JSON pipeline with the actual target (shell-quoted when needed), and apply
  commands carry `--target`. Check/fix summaries point at the real target and
  distinguish findings from mechanical patches.
- **Duplicate-value auto-fixes require explicit canonical consent** — the first
  declaration is now only a suggestion. A canonical token must be confirmed via
  `--canonical secondary=primary`, an alias decision, the wizard, or the
  `canonical` API/MCP option before an alias patch is generated. Ambiguous
  duplicates are classified as judgmental and are never silently rewritten.
- **Namespace findings no longer flag ordinary token categories** — `--color-*`
  next to `--space-*` is treated as a normal taxonomy. A custom family is
  flagged when it competes with another custom family or overlaps a category's
  value kind (for example `--bg-*` colours next to `--color-*`).
- **Human output uses decision language** — CLI summaries now say `Safe to
  auto-fix`, `Needs a decision`, and `Needs engineering` instead of exposing
  the internal mechanical/judgmental vocabulary.
- **HTML reports are decision workspaces** — reports show role counts, include
  plain-language guidance, and let reviewers choose the canonical token for
  each duplicate-value group before exporting `decisions.json`.

## [1.13.6] - 2026-12-01

**Non-breaking**

### Added

- **Repeatable manifest validation** — `scripts/validate-manifests.sh` (also a
  CI and release step) validates `polish-mono/server.json` against the official
  MCP server schema and `smithery.yaml` against the Smithery config shape, so
  the registry manifests carry machine-checked evidence.

### Changed

- **Core API freeze takes effect with this release** — the frozen core
  contract declared in [docs/api-stability.md](docs/api-stability.md) ships in
  v1.13.6; `server.json` and `package.json` manifests are synced to 1.13.6.
- **`SKILL.md` ships in the npm package** — `skills` is now included in
  `package.json` `files`, so npm installs receive the agent skill without
  copying it from GitHub.

### Fixed

- **`scripts/record-demo.sh` no longer picks a stale global `polish`** — the
  repo's own bin is now preferred over `polish` on PATH, and every candidate is
  probed for a `demo` command before use, so a stale global install can no
  longer abort the recording with `unknown command "demo"`.

## [1.13.5] - 2026-12-01

**Non-breaking**

### Fixed

- **Named-color decisions are applied by `polish confirm`** — v1.13.4 mapped
  basic named colors to hex when collecting literals, but the tokenize
  matching path still compared with the global `normalizeValue`, so a
  decision for `white` never matched occurrences collected as `white`
  (normalized to `#ffffff`): the run reported `partial`, exited 1, and left
  the source unchanged. A new `normalizeLiteral` helper combines the
  named-color map with the global normalizer, and every literal-vs-value
  comparison point (confirm, preflight, cross, scan) now uses it, so
  decisions and occurrences match regardless of which form the source uses.
  The global `normalizeValue` semantics are unchanged.

## [1.13.4] - 2026-12-01

**Non-breaking**

### Fixed

- **Spaced functional color notations are collected again** — `extractLiterals`
  split declaration values on whitespace before matching, so spaced `rgb()`
  / `rgba()` / `hsl()` / `hsla()` values were torn apart and silently dropped
  (the worst form: a project whose only hardcoded values used spaced
  functional colors was reported greenfield with a clean exit). Functional
  color notations are now matched as a single component before the split,
  and `normalizeValue` treats spaced and comma forms identically, so
  `rgba(0 0 0 .5)` and `rgba(0, 0, 0, .5)` cluster together.
- **Basic named colors normalize to their hex equivalent** — the 16 HTML
  basic-color keywords (plus the grey/cyan/magenta aliases) now map to
  hex when collected (`white` clusters with `#fff`), while every other
  named color is still matched as-is, never normalized.
- **All 17 export subpaths carry TypeScript declarations** — every `exports`
  entry now maps to a `types` file, including `./seed`, `./vocab`,
  `./instructions`, `./preflight` and `./mcp`, which previously had no
  declaration file at all.

## [1.13.3] - 2026-11-30

### Fixed

- **`setProperty()` literals are tokenized again** — the v1.13.2 positional
  substitution anchored only `prop: value` declarations, so a literal
  collected from `el.style.setProperty('padding', '24px')` matched no anchor,
  the substitution was skipped, and `polish confirm` reported the whole
  decision as unmatched (non-zero exit, nothing applied). Anchor matching now
  recognizes both forms: `prop: value` declarations and `setProperty('prop',
  value)` calls, including double-quoted arguments and mixed quotes.
  setProperty values on their own lines and on the same line as style
  objects both substitute positionally, one merged patch per line, with the
  same backup/apply guarantees as before.

## [1.13.2] - 2026-11-30

### Fixed

- **Same-line same-value different-kind tokenize substitutions no longer
  cross-contaminate** — `polish confirm` previously merged per-line
  substitutions by value alone and applied them with a global `replace()`,
  so a line like `.x { padding: 24px; font-size: 24px }` turned **both**
  occurrences into the same token (the font-size token), leaving the space
  token orphaned while reporting a clean run. Substitutions are now positional:
  each value occurrence is attributed to the nearest preceding property
  declaration on its line and rewritten only when that declaration's kind
  matches the decision's kind, applied back-to-front so offsets stay stable.
  Subs are deduped by value **and** kind; one replace patch per line,
  apply's all-or-nothing/backup semantics, and kind-less legacy behaviour
  are unchanged.

## [1.13.1] - 2026-11-30

### Fixed

- **JSX camelCase style properties are now scanned** — `parse.js` normalizes
  JS style-object keys (`backgroundColor`, `borderColor`, `borderRadius`,
  `fontSize`, …) to kebab-case at the extraction entry point, so React /
  Next.js style objects are no longer missed by `seed`/`confirm` and
  `check` stops reporting a false "clean" while literals remain.
  `setProperty('backgroundColor', …)` is covered too.
- **Literal clusters no longer merge across kinds** — clustering is now keyed
  by kind + normalized value, so the same value used by different properties
  (e.g. 24px as `padding` and as `font-size`) forms separate clusters and
  never names one semantics into the other. `tokens.seed.json` `map[]` entries
  now carry the cluster `kind`, and `polish confirm` matches decisions by
  value **and** kind (kind-less decisions keep the legacy value-only
  behaviour). The ambiguity refusal is scoped to same value + kind.

### Changed

- `polish confirm` diagnostics (medium-confidence naming note, unmatched
  decisions) now print to **stderr**, keeping stdout a pure JSON document
  when `--summary` is absent.
- `--summary` apply output now points at the backup manifest
  (`Backup manifest: included in the JSON output (run without --summary)`)
  when backups were written.

## [1.13.0] - 2026-11-30

### Added

- **Default token system (`polish-default`)** — `src/defaults.js` ships the
  naming vocabulary and numeric scales: three closed roles
  (`surface` / `text` / `border`), a fixed component-word list,
  property → role mapping (`color`→text, `background(-color)`→surface,
  `border-color`→border), and deterministic px scales for space / radius /
  font-size. Colour *values* are deliberately not defined — only the
  semantic names ship.
- **Semantic auto-naming in `seed`** — literal clusters now get semantic
  names derived from three signals: the property (→ role), the selector
  (→ variant), and the value (→ nearest scale step). Confidence tiers,
  following a prefer-no-wrong-name policy:
  - `high` — property **and** component-selector signal (e.g.
    `--color-surface-card`); applied automatically, not provisional.
  - `medium` — a single signal (e.g. `--color-text`, `--space-2`);
    applied but surfaced by `polish confirm` for review before running.
  - `low` — no signal or a triggered guard; falls back to the
    `--{kind}-{ordinal}` name so no wrong semantic name ever enters the
    system.
  Four guards keep the vocabulary closed: word-list validation, role-conflict
  demotion, name-uniqueness (later duplicates demote and their ordinal skips
  taken names so `tokens.css` never gets two `--space-2`), and
  demotion when the name is already declared in the project.
- **`polish init --starter=polish-default`** — greenfield mode writes the
  default system's scale `tokens.css` (`--space-2: 8px` …) plus the colour
  semantic layer as names-only guidance, instead of an empty scaffold.
- **Node API** — `DEFAULT_SYSTEM`, `renderDefaultCss()`, `scaleStepOf()`,
  `roleOfProperty()`, and `suggestName()` exported from the package root
  with bundled type declarations.

### Changed

- **`seed`'s `tokens.seed.json` map entries gain** `namingConfidence` and
  `suggestionBasis` fields; `chosenName` remains the single authority for
  `polish confirm`, and the existing structure is unchanged
  (`seed → confirm → re-audit` stays backward compatible). `tokens.css`
  draft comments mark non-high names as provisional.
- **`polish confirm` prints a review note** listing medium-confidence
  suggestions before applying, so single-signal names are never applied
  silently.
- **Literal extraction carries the selector** — literals from stylesheet
  rules now record their selector, the input the semantic naming needs
  (additive field, no consumer impact).

### Notes

- P1's migrate naming calibration is resolved: ordinal-only shells are
  replaced by tiered semantic naming. Clusters with conflicting roles (a
  value used as both background and text) still fall back to ordinals —
  that is the guard working as designed.

## [1.12.0] - 2026-11-30

### Added

- **`polish init`** — one-command onboarding with three auto-detected modes
  (`generate` when root tokens exist, `migrate` when only hardcoded literals
  exist, `greenfield` for a fresh project). `migrate` reuses `seed` to
  draft `tokens.css` + `tokens.seed.json`; all modes write the token
  contract into `AGENTS.md` as a managed section
  (`<!-- polish:start -->` … `<!-- polish:end -->`) that re-running replaces
  idempotently without swallowing user content. Flags: `--mode`,
  `--starter=<brand>` (greenfield), `--agent`, `--force`. Files that init
  would overwrite wholesale are refused without `--force` and every write
  goes through the shared backup/atomic-write/rollback path — init never
  modifies source style files.
- **`polish agent init --claude|--cursor|--windsurf`** — writes agent rule
  files (`.claude/skills/polish/SKILL.md`, `.cursor/rules/polish.mdc`,
  `.windsurfrules`) as thin wrappers around the single-source contract text
  from `instructions` (semantically identical per platform, never
  independently maintained). `polish init --agent=<platform>` writes them
  in one step. Windsurf is a managed-section file; Claude/Cursor rule files
  are refused without `--force`.
- **Node API** — `init()`, `agentInit()`, `agentRulePaths()`,
  `renderAgentRule()`, plus `INIT_MODES` / `AGENT_PLATFORMS` constants,
  exported from the package root with bundled type declarations.
- **Shared safety primitives** — `src/lib/safe-write.js` (backup + atomic
  write, extracted from `apply`) and `src/lib/managed.js` (managed-section
  upsert) used by init, agent rules, and apply.

### Changed

- **`polish demo`'s printed next-step chain switched** from
  `seed → confirm → check` to `init → confirm → check` — the demo fixture
  is now consumed by `polish init` end to end (P1 acceptance chain:
  `demo → init → confirm → re-audit`).
- **`apply` refactored** to use the shared `lib/safe-write.js` primitives;
  backup and atomic-write behavior is unchanged (full test suite green).
- **READMEs (EN + ZH) updated**: `polish init` is now the 30-second entry
  point for both journeys, the commands table gains `init` and
  `agent init`, and the Agent integration section documents the three
  platform rule files.

### Notes

- P1 migrate naming calibration: draft token names remain
  `--{kind}-{ordinal}` shells — semantic auto-naming is P2. P1 delivers
  the working `init → confirm → re-audit` flow, not the naming experience.

## [1.11.1] - 2026-11-30

### Added

- **`polish demo`** — writes a reproducible sample AI-generated project
  (inline styles, hardcoded CSS, JSX style objects) into a temp directory
  (or `--target=dir`) and prints the exact next commands. The sample content
  is the canonical acceptance-chain fixture: P1's `polish init` reuses it as
  the fixed input for the `demo → init → confirm` chain.
- **Node API `createDemo()`** — the same sample generator, exported from the
  package root.

### Changed

- **README restructured** around the one-line promise ("Make AI-generated
  pages maintainable") with a 30-second start path, the three symptoms of
  AI-generated code, and the two user journeys. The command reference, MCP
  integration, and API details are preserved but moved below the first
  screens. Both English and Chinese READMEs updated.
- **`npm description` and all 12 MCP tool descriptions reworded** around the
  same promise, so the first touchpoint (the agent's tool list) carries it.
  Description-only changes — no schema, parameter, or return-structure
  changes; non-breaking.


## [1.11.0] - 2026-11-30

### Added

- **Generation-side integration** — a read-only layer that keeps generation
  token-first *before* files land on disk, complementing the post-hoc audit.
  - `polish vocab <target>` (or `--starter=<brand>`) — structured vocab of
    root tokens grouped by kind (color / space / radius / font-size) with
    `gaps` for empty categories; `--starter` emits a starter vocab from a
    bundled brand (vercel, stripe, linear, notion, anthropic, github,
    shadcn, figma).
  - `polish instructions [<target>]` — the token contract text (always use
    `var(--name)`, never raw literals), with the project's allowed root
    tokens embedded when a target is passed.
  - `polish preflight <file> [--vocab=dir]` — read-only check of a file's
    hardcoded literals against a vocab; unmatched literals get a suggested
    name `--{kind}-{n}`. Exit 0 = clean, 1 = drift found.
  - **Candidate marker escape hatch** — `/* polish: candidate */` (CSS /
    SCSS / Less), `// polish: candidate` (JS / TS / JSX / TSX / MJS / CJS),
    and `<!-- polish: candidate -->` (HTML); Vue / Svelte accept any of the
    three. The case-sensitive marker must sit on the same line as the value
    it exempts.
  - `polish_vocab` and `polish_preflight` MCP tools, plus the
    `polish_token_contract` prompt via the MCP `prompts` capability (the
    server now advertises `capabilities.prompts`).
  - Node API exports `vocab`, `starterVocab`, `instructions`, and `preflight`
    from the package root, with matching type declarations and three new
    package subpath exports (`./vocab`, `./instructions`, `./preflight`).

## [1.10.1] - 2026-11-27

### Fixed

- **Line-number drift in `parseCss`** — multiple declarations on one physical
  line were all recorded on the following line from the second declaration
  onward, corrupting delete/alias/rename and tokenize patch targets.
- **`map[].chosenName` was a dead field** — `polish confirm` read the cached
  `decisions` array and ignored the edited `chosenName`. The CLI now rebuilds
  tokenize decisions from the naming map (`decisions` is a generated cache);
  `seed.js` docs and the MCP tool description corrected to match.
- **`add` patch landed outside the `:root` block** — declaration patches are
  now inserted before the `:root` closing brace with proper indentation, and
  the seed flow renames the provisional declaration instead of appending a
  duplicate declaration with the same value.
- **Half-applied runs reported full success** — `polish confirm --summary`
  now reports status `partial` (and never "All patches applied successfully")
  when some decisions were unmatched, even when the remaining patches applied.
- `LITERAL_PROPS` whitelist now includes `background-color` (was missing,
  so the common spelling was not tokenized).

### Added

- End-to-end smoke test pinned in the suite: single-line CSS → `polish seed`
  → edited `chosenName` → `polish confirm` → re-audit reports zero findings.

## [1.10.0] - 2026-11-27

### Added

- `literal-cluster` finding (info / judgmental / priority 13): repeated literal values (colors, spacing, radii, font sizes) are detected across CSS, HTML inline styles, and JS/JSX CSS-context style values.
- `polish seed` command and `polish_seed` MCP tool (10th tool): generate a draft `tokens.css` and an authoritative `tokens.seed.json` (naming map + `tokenize` decisions) from literal clusters; refuses to overwrite existing files without `--force`.
- `tokenize` decisions in `polish confirm`: literals are replaced with `var()` references, merged into one patch per file+line, flowing through the existing backup/rollback apply path.
- Node API `seed(target, opts)` exported from the package root.

### Changed

- `confirm()` now returns `{ patches, unmatched }` instead of a bare patch array; decisions that cannot be fulfilled are reported, never silently skipped. `polish confirm` exits 1 when any decision is unmatched.
- 0-token warning note now points at `:root` declarations and `polish seed`.

## [1.9.2] - 2026-11-26

### Fixed

- **No false green light on token-less projects** — auditing a project
  with no design tokens now surfaces a warning note ("No design tokens
  found — polish audits token relationships and cannot detect hardcoded
  values without tokens") instead of "No issues found. Your tokens look
  clean." The note flows through `audit`, `check`, `fix`, the HTML
  report banner, and the wizard; `check` still exits 0, since a missing
  token system is not an error. `AuditReport.summary` gains a `notes`
  field.
- **`polish fix --dry-run --summary` no longer claims patches were
  applied** — dry runs now print a preview line ("Preview: N mechanical
  patches would be applied — no files modified") instead of the
  misleading "Applying N patches… Applied: 0… All patches applied
  successfully."

### Documentation

- **Runtime-only findings annotated in the READMEs** — the `hardcoded`
  and `runtime-drift` entries in the "What it can find" lists now state
  they are detected only with runtime measurement (`measure()`), not by
  static scans.

## [1.9.1] - 2026-11-26

### Fixed

- **`apply()` is now strictly all-or-nothing** — any patch failing
  pre-validation aborts the entire run before anything is written
  (`status: "aborted"`); an execution-time failure rolls back every file
  written by the run (`status: "rolledBack"`). The result now carries a
  `status` field and a run-scoped backup manifest (`backups` entries with
  `runId`; later runs snapshot to `<file>.backup.<runId>` without
  overwriting the original `<file>.backup`), so callers no longer need to
  merge applied/failed state themselves.
- **`rollback()` path validation (security)** — only server-generated
  canonical backup paths are accepted (`<file>.backup` or
  `<file>.backup.<runId>` matching the entry's `runId`); arbitrary paths
  are refused, closing an injection path that could have restored foreign
  file content into a target directory.

### Changed

- **Formal MCP contract** — every tool in `tools/list` now carries an
  `outputSchema`, and every `tools/call` result includes a machine-readable
  `structuredContent` alongside the text payload. `polish_apply` now
  requires `target`, and `delete`/`rewrite` patches require `before`
  (enforced by conditional schema rules).
- **Docs/types/examples unified to the real contract** — patch vocabulary
  is `replace`/`add`/`delete`/`rewrite` (no `rename` as a patch type;
  `rename` remains a `polish confirm` decision action), `ignore` is an
  array in MCP examples, `scan(target, opts)` signature corrected, and all
  apply examples now pass an explicit `target`.
- **Release package QA** — CI and release workflows run the test suite and
  typecheck via direct commands (the tarball ships no `test/` or
  `tsconfig.json`, so `npm test`/`npm run typecheck` scripts were removed
  to avoid false-green post-install failures); the pack smoke test now
  installs the tarball like a real user, imports all 13 export subpaths,
  and performs a full MCP handshake (initialize → tools/list →
  tools/call); the release workflow verifies tag/package.json/
  package-lock/CHANGELOG version consistency.
- **README AI install wording** — the AI install path now correctly
  states it requires an AI coding agent with terminal access (not a plain
  chat window), and adds safety notes for apply, backups, and
  `doctor --install`.

## [1.9.0] - 2026-11-25

### Added

- **Transactional apply with rollback** — `apply()` now runs in two phases:
  every patch is pre-validated against the current file contents before any
  write, and if a patch fails at execution time (line shifted or changed
  mid-run), every file written by that run is automatically restored from its
  backup. Every run returns a backups manifest (`{ file, backup }` entries)
  that can be passed to the new `rollback()` to restore files later.
  Surfaced as a new `polish rollback <backups.json> [--target=dir]` CLI
  command and a `polish_rollback` MCP tool (both require an explicit target
  and refuse to touch anything outside it). `apply()` results now include
  `backups` and `rolledBack`.

- **Finding metadata registry** — all 12 finding types now live in one
  registry (`src/findings.js`) holding severity, priority, classification
  (mechanical vs judgmental), and the plain-language explanation.
  `cross()`, `plan()`, and `polish explain` all read from it, so the
  severities in the audit output, the plan ranking, and the explain
  text can no longer drift apart. `tailwind-utility-var` gains a
  priority rank and a full explanation (previously it was detectable
  but undocumented).

- **Type declarations for the `./parse` subpath** — the `./parse` package
  export now ships matching `src/parse.d.ts` declarations, so TypeScript
  consumers importing `polish-design-tokens/parse` get the full parser
  API typed (previously the subpath resolved without types).

### Fixed

- **Parser lexical boundaries** — `.jsx`/`.tsx` files no longer treat JSX
  prose text as code: `var(--x)` inside JSX text content no longer produces
  phantom `dangling` references, while references in `style` objects,
  attributes, and quoted strings are still detected. `.vue` and `.svelte`
  single-file components are now dispatched properly: `<template>` inline
  styles, `<script>` style objects, and `<style>` blocks are each parsed
  with the right lexer (previously both fell through to the CSS parser).
  Also fixed a masking bug where the `{` of a template interpolation was
  dropped from the masked copy, breaking the length-preservation invariant
  that keeps offsets and line numbers aligned.

- **MCP/apply contract tightening** — `delete` patches now require `before`
  (the expected original line text); a delete without it is rejected instead
  of deleting blindly by line number. The patch vocabulary is unified to
  `replace` / `add` / `delete` / `rewrite`: the schema no longer advertises
  `rename`, and namespace-rename patches from `polish_diff` now emit
  `rewrite` (previously they emitted a `rename` type that `apply` did not
  implement, so the patch silently did nothing). `polish_audit` now echoes
  the `observation` data it received instead of only a document count. The
  `ignore` option is documented as an array of path fragments (the module
  API still accepts a comma-separated string as well).

- **Release/CI pack smoke assertion** — the tarball smoke step in
  `.github/workflows/ci.yml` and `release.yml` now asserts the `check`
  report output instead of the exit code: the demo project is intentionally
  flawed, so a correct run exits 1 and would have failed the step under
  `set -e`.

## [1.8.1]

### Fixed

- **MCP output contract** — `polish_audit`, `polish_plan`, and `polish_diff`
  returned wrapper objects (`{ findings, summary, graphSummary, observation }`,
  `{ plan, summary }`, `{ patches, preview }`) while the README and MCP
  integration guide documented bare `AuditReport` / `PlanAction[]` / `Patch[]`.
  The wrappers are kept (they carry useful summary data), and all documentation
  now describes the actual response shapes. Tool descriptions in the MCP server
  now state the wrapper shapes explicitly. Added wire-level round-trip tests
  driving `audit → plan → diff → apply` over the JSON-RPC protocol, plus a
  contract test asserting each tool's documented wrapper keys.

- **False references from comments and strings** — the parser extracted
  `var()` references from raw source text, so `var(--x)` inside CSS/JS
  comments, JS documentation strings, and template literals was treated as a
  real reference and produced phantom `dangling` findings. References are now
  extracted from a lexically masked copy: comments are always masked, CSS
  string literals are masked, and JS strings/templates survive only when they
  sit in a CSS context (style-object values, custom-property values, or
  `setProperty()` arguments). Line numbers are preserved through masking.
  Added regression tests covering each boundary.

- **Stale deletes could remove the wrong line** — `delete` patches carried no
  original-line text, so apply() deleted purely by line number and could
  remove an unrelated line if the file changed after the audit. `confirm`
  now embeds the declaration's original line text in each delete patch (and
  drops decisions whose target line can no longer be verified), and `apply`
  refuses deletes whose line content no longer matches, reporting them as
  stale. File writes are now atomic (temp file + rename), so a failed write
  can never leave a half-written file.

### Added

- **Release infrastructure** — CI now runs the test suite across a Node 18/20/
  22 matrix with `npm ci`, plus a `typecheck` step validating the published
  `.d.ts` declarations (`tsc --noEmit`, new `tsconfig.json`). A new
  tag-driven **Release** workflow verifies the tag matches `package.json`,
  publishes to npm with the `NPM_TOKEN` secret, and creates a GitHub release
  with auto-generated notes. CONTRIBUTING documents the tag-driven release
  process.

## [1.8.0]

### Added

- **`polish report` filtering & search** — the HTML report toolbar now has a
  search box (matches token names, finding ids, and titles, case-insensitive)
  and severity chips (All / Error / Warn / Info). Non-matching cards are hidden,
  empty sections collapse, a "Showing X of Y findings" counter is shown, and a
  no-match empty state appears when nothing matches.

### Fixed

- **MCP `polish_apply` patch type mismatch** — the `polish_apply` input schema
  advertised `remove` as a patch type, but the apply implementation and the
  decision generator use `delete`. Agents following the schema could never send
  a valid delete patch. The schema enum now lists `delete`; add MCP end-to-end
  tests (initialize → tools/list → tools/call, boundary rejection, missing-target
  error).
- **Walkthrough dangling example** — the walkthrough previously presented
  `dangling` as a mechanical, auto-fixable finding with an `add` patch. `dangling`
  is judgmental: the walkthrough, demo plan, and demo patches now match the
  current implementation, and all demo artifacts were regenerated with the
  current pipeline.
- **`polish apply` quick-start examples** — the four-step pipeline in all four
  READMEs now passes `--target=./my-project` so patches resolve against the
  audited project instead of the shell's current directory.

### Changed

- Archived legacy `token-audit`-era examples (URL-fetched audits and static
  previews) under `examples/legacy-token-audit/` with a README explaining their
  provenance. Updated remaining source/docs references from `token-audit` /
  `token-audit-mcp` naming to current `polish` naming.

## [1.7.2]

### Changed

- `polish report`: added color swatches for hex values in evidence rows, and a
  "Copy decisions.json" button alongside download.

## [1.7.1]

### Changed

- `polish report`: tidied card/section spacing and rounded severity section
  corners.

## [1.7.0]

### Added

- **`polish report`** — generates a self-contained interactive HTML report:
  findings grouped by severity, decision checkboxes for orphan (delete) and
  duplicate-value (alias) findings, and download/copy of `decisions.json` for
  `polish confirm`.

## [1.6.0]

### Added

- **`polish check` and `polish fix`** — one-shot read-only audit and one-shot
  audit + mechanical-fix commands, so common workflows don't require chaining
  JSON files.

## [1.5.0]

### Added

- **`polish confirm`** — applies human-confirmed judgmental decisions (delete /
  alias / rename) with backups, closing the loop between the report and safe
  execution.

## [1.4.29]

### Fixed

- apply boundary check fix: patch paths are resolved against the target before
  the boundary check, and symlinked paths are resolved physically.

## [1.4.x]

### Added

- Interactive wizard mode (`polish` with no arguments).
- `polish explain` command and color-coded CLI output.
- `polish doctor` command (optional dependencies check, `--install` support).
- `--summary` and `--install` flags for user-friendly CLI output.
- Bilingual READMEs (English / 中文) with language switchers; translated docs
  pages.

### Fixed

- duplicate-value patches now target the **secondary** token's line, preventing
  self-referencing aliases (`--x: var(--x)`).
- `polish_diff` and `polish_apply` resolve relative paths via the target
  parameter; `apply()` defaults its target to `process.cwd()` to close the
  Node API boundary gap.
- conflict / cascade-override / namespace reclassified as judgmental — they
  require human canonical-value decisions.
- Findings translated to English; TypeScript type definitions added; automated
  tests and GitHub Actions CI workflow.

[Unreleased]: https://github.com/maxdeng007/polish-design-tokens/compare/v2.1.0...HEAD
[2.1.0]: https://github.com/maxdeng007/polish-design-tokens/compare/v2.0.1...v2.1.0
[2.0.1]: https://github.com/maxdeng007/polish-design-tokens/compare/v2.0.0...v2.0.1
[2.0.0]: https://github.com/maxdeng007/polish-design-tokens/compare/v1.13.6...v2.0.0
[1.8.1]: https://github.com/maxdeng007/polish-design-tokens/compare/v1.8.0...v1.8.1
[1.8.0]: https://github.com/maxdeng007/polish-design-tokens/compare/v1.7.2...v1.8.0
[1.7.2]: https://github.com/maxdeng007/polish-design-tokens/compare/v1.7.1...v1.7.2
[1.7.1]: https://github.com/maxdeng007/polish-design-tokens/compare/v1.7.0...v1.7.1
[1.7.0]: https://github.com/maxdeng007/polish-design-tokens/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/maxdeng007/polish-design-tokens/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/maxdeng007/polish-design-tokens/compare/v1.4.29...v1.5.0
