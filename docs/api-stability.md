# API Stability

## Frozen core contract

**Core API frozen since v1.13.6.**

The functions listed below are the frozen core contract of `polish-design-tokens`.
From v1.13.6 onward:

- **Only additions are allowed**: new fields on existing return structures, or
  new package export subpaths.
- **No existing return structure may change**: existing fields keep their names
  and semantics. Renaming, removing, or reshaping a field is a breaking change
  and is not permitted within the frozen core.
- **Additive behaviour changes** (e.g. a new field carrying extra diagnostic
  detail) do not break the contract as long as consumers that ignore the field
  keep working.

## Consumers

The frozen contract exists so that three consumer surfaces can rely on it:

1. **The CLI** (`polish` commands) — built on the same return structures.
2. **The MCP server** (12 `polish_*` tools) — maps tool results onto the same
   structures; the tool surface itself is covered by the same freeze.
3. **The Node API** — every export subpath in `package.json` `exports`.

## Frozen return structures

### `scan(target, opts)` → DeclarationGraph

```
{
  version: 1,
  root: string,            // resolved scan root
  target: string,          // resolved scan target
  files: string[],         // relative file paths scanned
  themes: string[],
  declarations: Declaration[],
  references: Reference[],
  literals: Literal[],
  conflicts: Conflict[],
  dangling: { name, count }[],
  orphans: { name, declarations, scopes }[],
  summary: { files, declarations, uniqueTokens, references, literals,
             conflicts, dangling, orphans }
}
```

### `seed(...)` → SeedResult

```
{
  target: string,
  output: string,           // output directory
  tokensCss: string,        // path of the generated tokens.css
  seedFile: string,         // path of the generated tokens.seed.json
  outputFiles: string[],
  tokenCount: number,
  clusterCount: number,
  naming: object | null,
  decisions: { action: 'tokenize', value: string, kind: string | undefined, to: string }[]
}
```

The seed **file** on disk (`tokens.seed.json`) carries
`{ target, values[], map[], decisions[] }`; `map` entries are
`{ value, kind, chosenName, provisional, namingConfidence, suggestionBasis }`
and are the authoritative, human-editable tier. `decisions` is a generated
cache of `map` and is the array fed to `polish confirm`.

### `confirm(decisions, graph, target?)` → ConfirmResult

```
{
  patches: Patch[],
  unmatched: { decision: object, reason: string }[]
}
```

`Patch` variants (the union is frozen; each variant keeps its fields):

- `{ type: 'delete', file, line, before, after: '', reason, findingId: 'orphan' }`
- `{ type: 'replace', file, line, before, after, reason, findingId: 'literal-cluster' | 'orphan' | ... }`
  (multi-substitution merges on the same line produce one `replace`)
- `{ type: 'rewrite', file, line, before, after, reason, findingId: 'namespace' }`
- `{ type: 'add', file: 'tokens.css', line, after, reason, findingId: 'literal-cluster' }`

### `init(target, opts)` → InitResult

```
{
  target: string,
  mode: 'migrate' | 'greenfield',
  agent: string | null,
  literalCount: number,
  rootTokenCount: number,
  clusterCount: number,
  naming: object | null,
  starter: string | null,
  writes: string[],         // files written
  backups: string[],        // backup paths when pre-existing files were touched
  next: string[]            // human-readable next-step hints
}
```

### `preflight({ code, lang, vocab? })` → PreflightResult

```
{
  target: null,
  lang: string,
  vocab: { tokenCount: number, source: string | null },
  literals: { value, normalized, kind, property, line, status: 'matched' | 'unmatched',
               token?, suggestion? }[],
  candidates: { line, marker, value, kind }[],
  clean: boolean,
  summary: { literalCount, matchedCount, unmatchedCount, candidateCount }
}
```

### `vocab(target)` → VocabResult

```
{
  target: string | null,
  starter: null | { brand: string, source: string },
  tokens: { name, kind, value }[],
  byKind: { color: [], space: [], radius: [], 'font-size': [] },
  other: { name, kind, value }[],
  gaps: string[],
  summary: { tokenCount, kindCounts, gapCount }
}
```

### `instructions(opts?)` → string

Returns the contract text used by `polish agent init` (Claude / Cursor /
Windsurf wrappers all render from this single source). Frozen as a *content*
contract: the three platform outputs must keep carrying the core semantics
("never raw literals", the `polish preflight` verify step); wording and
extra sections may evolve.

## Deprecation policy

Any removal from the frozen core requires:

1. A **deprecation period of at least one minor version** — the field,
   function, or subpath stays present and functional for that full minor
   cycle while carrying a deprecation note.
2. **Migration notes** in the CHANGELOG entry that announces the removal,
   telling consumers how to move to the replacement.
3. The removal itself lands only in a subsequent release, never silently in
   the same release that deprecates.
