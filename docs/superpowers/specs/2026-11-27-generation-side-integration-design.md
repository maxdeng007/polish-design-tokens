# polish — Generation-Side Integration Design Spec

**Date:** 2026-11-27
**Status:** Approved — implementation plan follows
**Product:** polish — design token superpower tool: extract · critique · apply
**Target release:** v1.11.0

---

## 1. Background & Goals

The existing MCP tools and CLI commands are **post-hoc**: they audit files
that already exist on disk. A generation-side agent — an LLM writing the
first version of a project — has nothing on disk when it writes its first
line of code, so the audit tools have nothing to check. The gap is not in
*checking*; it is in *what there is to check*.

The key technical premise, verified against the codebase: `parseSource(text, file)`
in `src/lib/parse.js` is an exported text-level parser that dispatches by
extension (CSS / HTML / JS / JSX / TS / Vue / Svelte) and already returns
literal occurrences. Generation-side detection can reuse it directly — no
new parser, no changes to the existing scan pipeline.

This spec defines the **generation-side bridge**: three layers that let an
agent produce token-clean code *before* anything is written, plus a legal
escape hatch for values that have no token yet. Together with the existing
`polish seed` → `polish confirm` repair path, this closes the loop:

- **Pre-generation** — the agent learns the project's token vocabulary and
  the contract before writing code.
- **During generation** — the agent can check its in-flight code text
  read-only, without writing anything.
- **Post-generation** — the existing `polish check` audits what landed on
  disk (zero `literal-cluster` findings is the success state).

**Success criterion:** with a fixed prompt and the contract injected, an
agent generates code → `polish preflight` reports clean → `polish check`
reports zero `literal-cluster` findings — **no `seed`/`confirm` remediation
needed**. This is the hard metric that separates a *bridge* from a *repair
tool*. Because LLM output is stochastic, the criterion is statistical:
sample N runs (N ≥ 10) and require ≥ 90% clean. A single clean run proves
the prompt works; the sample proves it holds.

## 2. Scope

**In scope:**

- `polish vocab` (CLI + MCP tool) — read the project's root tokens into a
  structured vocabulary, with `gaps` (categories that have no token yet).
- `polish vocab --starter=<brand>` — cold-start mode: build a starter
  vocabulary from the 8 bundled brand reference data sets
  (`BUNDLED_BRANDS` in `src/handlers/bundled-design-md.js`).
- `polish instructions` (CLI-only) — generate the token-contract text for
  injection into `AGENTS.md` / `CLAUDE.md`. The same text is exposed to
  MCP clients natively via a **prompts** capability (one prompt,
  `polish_token_contract`), not as a tool.
- `polish preflight` (CLI + MCP tool) — text-level, **read-only** detection
  of hardcoded literals in code text: reports each literal, whether a vocab
  token already covers it, a suggested token name when it does not, and
  candidate-marker lines separately. **Never writes files.**
- The candidate escape hatch — a legal way for an agent to record "this
  value has no token yet" inline, recognized by preflight and categorized
  separately (never a violation).
- MCP `prompts` capability (`capabilities: { tools: {}, prompts: {} }`) with
  `prompts/list` and `prompts/get` handlers.
- Two new MCP tools (`polish_vocab`, `polish_preflight`) → tool count
  10 → 12; CI contract assertions updated accordingly.
- Node API exports (`vocab`, `instructions`, `preflight`), type
  declarations, tests, docs sync, CHANGELOG, version bump to v1.11.0.

**Out of scope (explicitly rejected):**

- **LLM API middleware** — cost and coupling; the contract text is static
  and readable by any agent.
- **Editor plugin** — the bridge must work for agent-generated code, not
  just human-edited files.
- **MCP resources** — the contract is a prompt (instructions the agent
  follows), not reference data the agent fetches.
- **Silent auto-rewrite at generation time** — violates the project's
  standing judgmental boundary: only human-confirmed tokenize decisions
  may write files. The generation-side layer is strictly read-only;
  writes remain `seed` / `confirm` / `apply`.
- A `polish_confirm` MCP tool (continues to be CLI/Node-API only —
  confirm is human-in-the-loop).
- Named-color normalization, cross-unit conversion (unchanged from the
  literal-cluster spec's declared non-goals).

## 3. Design Decisions (review outcome, 2026-11-27)

The proposal was reviewed against the codebase; the following decisions are
binding:

1. **`polish instructions` is CLI-only; the MCP surface is a prompt.**
   Adding an `polish_instructions` MCP tool would make the tool count 13
   for a text-generation concern that a prompt serves better (prompts are
   the agent-native way to receive instructions). Tool count stays **12**
   (the two new tools are `polish_vocab` and `polish_preflight`).
2. **vocab is root-only.** `polish vocab` reads declarations whose scope
   is `root` (i.e. `:root { ... }`). Theme-scoped and selector-scoped
   tokens are excluded — the vocabulary an agent must follow is the base
   token set.
3. **The candidate marker is three-state, per language.** A single binary
   syntax is incomplete: CSS has no `//` comments, HTML has neither. The
   marker forms are:
   - CSS / SCSS / LESS: `/* polish: candidate */`
   - JavaScript / TypeScript (incl. JSX/TSX): `// polish: candidate`
   - HTML: `<!-- polish: candidate -->`
   Vue/Svelte accept all three forms (mixed CSS/JS contexts). The marker
   is matched case-sensitively, lowercase, with flexible whitespace around
   `polish:` and `candidate`.
4. **Preflight suggestion names reuse the seed convention.** Suggested
   token names are `--{kind}-{ordinal}` (e.g. `--color-1`, `--space-2`),
   numbered per kind among the unmatched literals of the run, sorted by
   normalized value for determinism — the same rule `polish seed` uses
   (spec 2026-11-26 §6.3). The numbering is local to the run; it is a
   suggestion for a future seed, not a claim about the project's tokens.
5. **Premise wording is accurate.** Not "all 10 tools are post-hoc":
   `polish_style_lookup` serves reference data and `polish_seed` generates
   drafts. The precise statement: the *audit* tools only see what is on
   disk, and a generation-side agent has nothing on disk yet.
6. **The success criterion is statistical.** LLM output is stochastic; a
   single clean run is anecdotal. Verify with N ≥ 10 sampled runs and a
   ≥ 90% clean rate (see §1).
7. **The whole generation-side layer is read-only.** `vocab`,
   `instructions`, and `preflight` never write files. The only writes in
   the product remain the human-confirmed paths (`seed` drafts, `confirm`
   → `apply`).

## 4. Architecture

```
                    ┌───────────────────────── generation-side (read-only) ─────────────────────────┐
                    │                                                                            │
   tokens.css ─────▶│  polish vocab ──▶ vocab JSON (tokens / byKind / gaps)                       │
   (root :root)     │        │                                                                   │
                    │        ├── --starter=<brand> ──▶ starter vocab from BUNDLED_BRANDS          │
                    │        │                                                                   │
                    │        ▼                                                                   │
                    │  polish instructions ──▶ contract text (AGENTS.md / CLAUDE.md injection)    │
                    │        ▲  same text ──▶ MCP prompt polish_token_contract                   │
                    │        │                                                                   │
   code text ───────▶│  polish preflight ──▶ literals (matched/unmatched/candidate) + clean       │
   (file or --code)  │   reuses parseSource(text, file)                                            │
                    └──────────────────────────────────────────────────────────────────────────────┘
                                                   │
                                                   ▼  (post-generation, unchanged)
                                        polish check / audit ──▶ literal-cluster findings
```

**Module layout:**

| File | Responsibility |
|---|---|
| `src/vocab.js` (new) | `readVocab(source)`, `vocab(target, opts)`, `starterVocab(brand)` — root-token extraction, kind derivation, gaps, starter mapping |
| `src/instructions.js` (new) | `instructions(opts)` — contract text generation |
| `src/preflight.js` (new) | `preflight({ code, lang, vocab })`, `detectCandidates(text, lang)` — read-only literal detection + candidate recognition |
| `src/handlers/polish-vocab.js` (new) | MCP handler for `polish_vocab` |
| `src/handlers/polish-preflight.js` (new) | MCP handler for `polish_preflight` |
| `src/mcp-server.js` | +2 tools, +prompts capability (`prompts/list`, `prompts/get`) |
| `bin/polish.mjs` | +`vocab`, `instructions`, `preflight` commands |
| `src/index.js` / `src/types.d.ts` | Node API exports + type declarations |

## 5. Detailed Specification

### 5.1 `polish vocab`

**CLI:** `polish vocab <target> [--summary]` and
`polish vocab --starter=<brand> [--summary]`

`<target>` is a file or directory (same semantics as `scan()`). The vocab
is built from declarations with `scope === 'root'` found by scanning the
target.

**Output (JSON):**

```json
{
  "target": "./my-project",
  "starter": null,
  "tokens": [
    { "name": "--color-bg", "kind": "color", "value": "#0a0a0a" }
  ],
  "byKind": {
    "color": [{ "name": "--color-bg", "kind": "color", "value": "#0a0a0a" }],
    "space": [],
    "radius": [],
    "font-size": []
  },
  "other": [],
  "gaps": ["space", "radius", "font-size"],
  "summary": { "tokenCount": 1, "kindCounts": { "color": 1 }, "gapCount": 3 }
}
```

**Kind derivation.** A token's kind comes from its name using the project
convention `--{kind}-…`: the name must match
`^--(color|space|radius|font-size)(-|$)`; the matched group is the kind.
Names not matching any of the four kinds are listed under `other` (with
`kind: "other"`) and do not count toward any category. The four categories
are exactly the literal kinds of the whitelist
(`LITERAL_PROPS`: color, space, radius, font-size) — the vocabulary an
agent must follow is the vocabulary literals get classified into.

**gaps** is the subset of `[color, space, radius, font-size]` (in that
fixed order) with zero root tokens — the categories an agent will
necessarily need but cannot use yet.

**Starter mode.** `--starter=<brand>` ignores the target and builds a
vocab from `BUNDLED_BRANDS`:

- `colors`: every key becomes `--color-<key>` with the brand's value
  (e.g. key `bg-primary` → `--color-bg-primary`). The `--color-` prefix
  keeps kind derivation working for every starter token.
- `typography.baseSize` → `--font-size-base`.
- `spacing.baseUnit` → `--space-base`.
- Radius: the bundled `radius` field is prose, not structured data — the
  starter emits **no** radius tokens, so `radius` appears in `gaps`
  (honest: the starter covers what the reference data structurally
  provides).
- Output gains `"starter": { "brand": "<brand>", "source": "bundled" }`.

The brand must be one of the 8 bundled names; an unknown brand is an error
listing the available brands. Starter mode is read-only: it prints JSON,
it never writes files.

**Errors:** unknown starter brand → error listing available brands;
unreadable target → the existing scan error behavior.

### 5.2 `polish instructions`

**CLI:** `polish instructions [--target=dir]`

Generates the token-contract text (markdown) to inject into
`AGENTS.md` / `CLAUDE.md`. Without `--target`, the contract is generic
(rules + marker syntax + pointer to `polish vocab`). With `--target`, the
actual root tokens are read and embedded as an "Allowed tokens" section,
grouped by kind, names only (values live in `tokens.css`).

**Contract text (exact wording):**

```
## Design token contract (generated by `polish instructions`)

This project uses design tokens. When writing or editing UI code:

1. **Use tokens, never raw literals.** Reference colors, spacing, radii,
   and font sizes through `var(--name)`. Never hardcode values such as
   hex colors, `px` dimensions, or named colors in their place.

2. **Candidate escape hatch.** If a value you need has no token: do not
   hardcode it, and do not add a new token to the token file on your own.
   Mark the line with a candidate marker and continue:
   - CSS: `/* polish: candidate */`
   - JavaScript / TypeScript: `// polish: candidate`
   - HTML: `<!-- polish: candidate -->`
   A marked literal is a recorded gap, not a violation.

3. **Verify before finishing.** Run `polish preflight` on the code you
   generated (or `polish check` on the project) and fix every unmatched
   literal.
```

With `--target`, after item 3 a section is inserted:

```
## Allowed tokens (from <target>)

- color: --color-bg, --color-text-primary
- space: --space-1
```

(one bullet per non-empty kind, in the fixed order color, space, radius,
font-size; `other`-kind tokens are not listed).

**MCP prompt:** `polish_token_contract` with optional argument
`target` (string). `prompts/get` returns the same contract text as a
single user message. No MCP tool is added for instructions (§3.1).

### 5.3 `polish preflight`

**CLI:** `polish preflight <file> [--vocab=<dir|tokens.css>] [--summary]`
or `polish preflight --code=<text> --lang=<lang> [--vocab=...] [--summary]`

**Input modes:**

- File mode: `<file>` is parsed with `parseSource(text, file)` — the
  language is inferred from the extension (same dispatch as `scan()`).
- `--code` mode: raw code text; **`--lang` is required** (usage error
  otherwise). Valid langs: `css`, `scss`, `less`, `html`, `js`, `jsx`,
  `ts`, `tsx`, `mjs`, `cjs`, `vue`, `svelte`. Internally the text is
  parsed via `parseSource(text, 'input.<ext>')` so the existing dispatch
  is reused unchanged.

**Vocab input:** `--vocab` accepts a directory (root tokens via `scan`)
or a `.css` file (root declarations via `parseSource`). If omitted, the
vocab is empty — no literal matches, every literal is unmatched. A
vocab token whose value is an alias (`var(...)`) never matches a literal.

**Detection.** `parseSource`'s `literals` array provides every literal
occurrence (value, normalized, kind, property, line). For each occurrence:

- **matched** — a vocab token's normalized value equals the literal's
  `normalized` (exact match via the same `normalizeValue` semantics the
  clustering uses; no cross-unit or named-color normalization). The
  output carries the token's `name`.
- **unmatched** — no vocab token covers it. The output carries
  `suggestion`: `--{kind}-{n}`, where clusters of the same kind are
  sorted by normalized value and numbered from 1 (§3.4).
- **candidate** — the literal's physical line contains a candidate
  marker (§3.3, same-line rule). Candidate literals are exempt: they are
  recorded in `candidates` and never counted as unmatched.

**Candidate markers.** Detection is language-aware:

| Lang | Marker form | Regex |
|---|---|---|
| css / scss / less | block comment | `/\*\s*polish:\s*candidate\s*\*/` |
| js / jsx / ts / tsx / mjs / cjs | line comment | `//\s*polish:\s*candidate` |
| html / htm | HTML comment | `<!--\s*polish:\s*candidate\s*-->` |
| vue / svelte | all three forms | union of the above |

Case-sensitive, lowercase. The **same-line rule**: a marker exempts only
literals on the same physical line. A marker on a neighboring line does
not exempt anything.

**Output (JSON):**

```json
{
  "target": "a.css",
  "lang": "css",
  "vocab": { "tokenCount": 1, "source": "./my-project" },
  "literals": [
    { "value": "#fff", "normalized": "#fff", "kind": "color",
      "property": "color", "line": 2, "status": "matched", "token": "--color-bg" },
    { "value": "8px", "normalized": "8px", "kind": "space",
      "property": "padding", "line": 3, "status": "unmatched",
      "suggestion": "--space-1" }
  ],
  "candidates": [
    { "line": 5, "marker": "/* polish: candidate */", "value": "#eee", "kind": "color" }
  ],
  "clean": false,
  "summary": { "literalCount": 2, "matchedCount": 1, "unmatchedCount": 1, "candidateCount": 1 }
}
```

- `clean` is `true` iff `unmatchedCount === 0` (matched and candidate
  literals are acceptable).
- `literals` contains matched and unmatched occurrences only (candidates
  are separated into `candidates`).
- Exit codes: **0** clean, **1** findings (≥ 1 unmatched literal),
  **2** usage error (e.g. `--code` without `--lang`, unsupported lang).

**Read-only guarantee.** preflight performs no filesystem writes. This is
a hard contract, covered by a test that snapshots the target directory
before/after.

### 5.4 MCP surface

**Tools (12 total):**

- `polish_vocab` — `{ target?: string, starter?: string }`; `target`
  required unless `starter` is given. Returns the vocab JSON shape of
  §5.1 (with `outputSchema` + `structuredContent` contract like the
  other tools).
- `polish_preflight` — `{ code: string (required), lang: string
  (required), vocab?: string }`. Returns the preflight result shape of
  §5.3. `vocab` is a directory or `.css` file path on the server's
  filesystem.

**Prompts capability.** `initialize` advertises
`capabilities: { tools: {}, prompts: {} }`. New handlers:

- `prompts/list` → `{ prompts: [{ name: 'polish_token_contract',
  description, arguments: [{ name: 'target', description, required: false }] }] }`
- `prompts/get` with `{ name: 'polish_token_contract', arguments: { target? } }`
  → `{ description, messages: [{ role: 'user', content: { type: 'text',
  text: <contract text from §5.2> } }] }`

Unknown prompt name → JSON-RPC error `-32601`.

## 6. Contract Changes Summary

| Surface | Change |
|---|---|
| CLI | + `polish vocab <target> [--summary]`, `polish vocab --starter=<brand> [--summary]`, `polish instructions [--target=dir]`, `polish preflight <file> [--vocab=…] [--summary]`, `polish preflight --code=<text> --lang=<lang> [--vocab=…] [--summary]` |
| Node API | + `vocab(target, opts)`, `starterVocab(brand)`, `instructions(opts)`, `preflight(opts)` exported from package root |
| Types | + `Vocab`, `VocabToken`, `PreflightResult`, `PreflightLiteral`, `CandidateMarker`, `InstructionsResult` |
| MCP tools | + `polish_vocab`, `polish_preflight` (10 → **12**) |
| MCP capability | + `prompts` (`prompts/list`, `prompts/get`, prompt `polish_token_contract`) |
| CI | tool-count assertion 10 → 12; add `prompts/list` handshake assertion in the pack smoke |
| Docs | README ×4, `docs/mcp-integration.*` — new commands, tool count 12, prompts capability, candidate marker syntax |

## 7. Error Handling

| Condition | Behavior |
|---|---|
| Unknown `--starter` brand | Error listing the 8 available brands; exit 1 |
| `--code` without `--lang` | Usage error, exit 2 |
| Unsupported `--lang` value | Usage error listing valid langs, exit 2 |
| `--vocab` path unreadable / not a dir or .css file | Error; exit 1 |
| Vocab file contains no root declarations | Empty vocab (no error); all literals unmatched |
| Unknown MCP prompt name | JSON-RPC error `-32601` |
| `polish_preflight` missing required `code`/`lang` | Tool returns `isError` (handler-level, like other tools) |
| preflight target file unreadable | Error; exit 1 |

## 8. Testing Plan

- **vocab:** root-only filtering (theme/selector-scoped tokens excluded);
  kind derivation by name prefix; `other` bucket for non-convention
  names; `gaps` ordering and content; starter mode (structure, `--color-`
  prefix, `--font-size-base`, `--space-base`, radius in gaps); unknown
  brand error lists brands; empty project → all four kinds in gaps.
- **instructions:** generic contract contains the three rules and all
  three marker forms verbatim; with `--target` embeds the allowed-token
  list grouped by kind in fixed order; `other` tokens not listed.
- **preflight:**
  - file mode infers lang from extension (css, html, jsx);
  - `--code` without `--lang` → exit 2; unsupported lang → exit 2;
  - matched literal (vocab value equals literal) → status `matched`,
    `token` name present;
  - unmatched literal → status `unmatched`, `suggestion` follows
    `--{kind}-{n}` numbering (sorted by normalized value, from 1);
  - candidate exemptions: CSS block marker, JS line marker, HTML marker
    each exempt the same-line literal; marker on a different line does
    NOT exempt;
  - vue/svelte accept all three marker forms;
  - `clean` true iff no unmatched; exit codes 0/1;
  - **read-only:** directory state unchanged after preflight (snapshot
    comparison);
  - alias-valued vocab tokens never match;
  - empty vocab → everything unmatched.
- **MCP:** `tools/list` count is **12**; both new tools advertise
  `outputSchema` and return `structuredContent`; `initialize`
  capabilities include `prompts`; `prompts/list` returns
  `polish_token_contract`; `prompts/get` returns the contract text;
  unknown prompt → `-32601`; missing required args → `isError`.
- **contract/types:** new exports importable from the package root and
  subpaths; `tsc --noEmit` clean.
- **regression:** existing 308 tests unchanged; CI pack smoke updated
  (12 tools + prompts handshake).

## 9. Deliverables & Documentation Sync

- `src/vocab.js`, `src/instructions.js`, `src/preflight.js` (new).
- `src/handlers/polish-vocab.js`, `src/handlers/polish-preflight.js` (new).
- `src/mcp-server.js` — two tools + prompts capability.
- `bin/polish.mjs` — three new commands + USAGE text.
- `src/index.js` — exports; `src/types.d.ts` — declarations.
- `test/vocab.test.js`, `test/instructions.test.js`, `test/preflight.test.js`
  (new); `test/mcp.test.js` extended.
- `.github/workflows/ci.yml` — tool count 12 + prompts handshake.
- Docs: `README.md`, `README.zh-CN.md`, `polish-mono/README.md`,
  `polish-mono/README.zh-CN.md`, `polish-mono/docs/mcp-integration.md`,
  `polish-mono/docs/mcp-integration.zh-CN.md` — new commands, MCP tool
  count 12, prompts capability, candidate marker syntax, Node API rows.
- `CHANGELOG.md` — new-capability entry.
- `package.json` / `package-lock.json` — version **1.11.0** (synced and
  committed **before** the release tag, per the release-pipeline lesson).

## 10. Release & Versioning

New capability → minor version bump per the project's SemVer policy:
**v1.11.0**. Tag-driven release workflow unchanged. The MCP tool-count
change (10 → 12) and the new `prompts` capability are contract changes
documented in the CHANGELOG.

## 11. Open Questions

All four open questions from the proposal are resolved (§3):

1. `polish_instructions` as an MCP tool — **no**; CLI-only plus the MCP
   prompt. Tool count stays 12.
2. vocab scope — **root-only**; theme/selector tokens excluded.
3. candidate marker syntax — **three-state per language** (§3.3, §5.3).
4. CI tool-count assertion — **10 → 12**, plus a `prompts/list` handshake
   assertion.
