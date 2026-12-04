![polish — Make AI-generated pages maintainable](banner.jpg)

[English](README.md) | [中文](README.zh-CN.md)

# polish — Make AI-generated pages maintainable

**AI-generated pages start messy: hardcoded colors, duplicated values, and naming that splits every time the model re-invents the wheel.** polish cleans that up — it scans your project for token problems, tells you exactly what needs a human decision, and applies explicitly confirmed fixes with backups.

Works as a CLI, an MCP server for AI coding agents, or a Node.js module. Zero runtime dependencies.

## 30-second start

One command, two journeys. Point `polish init` at a directory and it detects where you are and writes the token contract into `AGENTS.md` — plus a draft token file when it's a messy AI-generated project. No repo handy? Try it on the built-in sample first:

```bash
npx polish-design-tokens demo     # write a realistic AI-generated sample into a temp dir
npx polish-design-tokens init <that-dir>
```

```
Polish initialized (migrate mode)
  49 literal(s) → 8 candidate tokens in tokens.css
  Names are inferred with confidence; review tokens.seed.json

Next:
  polish confirm tokens.seed.json --target=/tmp/polish-demo-aAosLn
  polish check /tmp/polish-demo-aAosLn --summary   # re-audit: expect zero literal clusters
```

`init` picks the mode automatically: **generate** when root tokens already exist, **migrate** when only hardcoded literals are found, **greenfield** for a fresh project. Run the two commands above and you've seen the whole loop: detect repeated literals → confirm token names → re-audit clean. Then point the same commands at your own project.

## The problem it solves

AI generators produce code that *works* but doesn't *age well*. Three symptoms show up in almost every generated project:

| Symptom | What it looks like | What polish does |
|---|---|---|
| **Repeated values** | `#fff` in 14 places, `8px` in 9 places — every occurrence is a future divergence | surfaces them as token candidates (`literal-cluster`) |
| **Hardcoded literals** | raw colors and sizes scattered through CSS, HTML inline styles, and JSX style objects | detects them, matches them against your token vocabulary |
| **Naming split** | `--color-*`, `--bg-*`, `--text-*` families coexisting; tokens with no references, references with no tokens | reports `namespace`, `orphan`, `dangling` with priority ranking |

Literal matching covers hex colors, `rgb()` / `rgba()` / `hsl()` / `hsla()` in both comma- and space-separated forms, and CSS named colors. The 16 basic color keywords (plus the grey/cyan/magenta aliases) normalize to their hex equivalent and cluster with it; other named colors (e.g. `rebeccapurple`) are matched as-is and never normalized.

## Two journeys

**A. Before generation (stop new debt)** — for new projects, decide the tokens *before* the AI writes the page:

```bash
polish init .            # fresh project: writes the contract into AGENTS.md (greenfield mode)
polish vocab . --summary            # what tokens exist (or start from a brand: --starter=linear)
polish preflight page.jsx --vocab=. # check one generated file before it lands
```

**B. After generation (pay off old debt)** — for existing AI-generated projects:

```bash
polish init <target>              # detects migrate mode: draft tokens.css + tokens.seed.json + contract
#   review and edit the names in tokens.seed.json (the only human decision)
polish confirm tokens.seed.json --target=<target>
polish check <target> --summary     # re-audit: expect zero literal clusters
```

Both journeys use the same core commands — no vocab/seed/confirm vocabulary required to get started.

## Upgrading from 1.x

v2.0.0 changes duplicate-value automation:

- **1.x:** the first declaration became the canonical token automatically, so `polish fix <target>` could alias duplicates without asking.
- **2.0:** the first declaration is only a suggestion. Pass `--canonical secondary=primary`, confirm the alias in the wizard or HTML report, or provide the `canonical` map through the API/MCP. Without that decision, `plan()` / `runPipeline()` classify the duplicate as judgmental and `polish diff` produces no patch.

Other 2.0 changes: normal token categories such as `--color-*` and `--space-*` no longer trigger namespace warnings, reports are excluded from scans and include canonical selectors, and human output uses decision-focused labels.

## All commands

```bash
polish                                 # Launch the interactive wizard
polish demo  [--target=dir]            # Write a reproducible sample AI-generated project, print next commands
polish init  [target] [--mode=auto|generate|migrate|greenfield] [--starter=brand] [--agent=claude|cursor|windsurf|none] [--force]  # One-command onboarding: detect the mode, write the token contract (+ draft tokens for migrate)
polish agent init [--claude] [--cursor] [--windsurf] [--target=dir] [--force]  # Write agent rule files for Claude Code / Cursor / Windsurf
polish wizard [--target=dir] [--ignore=a,b]  # Guided pipeline with confirmation prompts
polish audit  <target> [--ignore=a,b] [--summary]  # Scan and output findings
polish check  <target> [--ignore=a,b]              # Health check: read-only summary, exit code = errors
polish fix    <target> [--ignore=a,b] [--dry-run] [--canonical=secondary=primary]  # One-shot fix with explicit canonical consent
polish report <target> [--ignore=a,b] [--output=f] # Generate interactive HTML report
polish plan   <findings.json> [--summary]   # Convert findings to an ordered action list
polish diff   <plan.json> [--summary]       # Generate mechanical patches from a plan
polish apply  <patches.json> [--summary]    # Apply patches (creates .backup files)
polish rollback <backups.json> [--target=dir] [--summary]  # Restore files from an apply run backup manifest
polish confirm <decisions.json> [--target=dir] [--summary]  # Apply designer-confirmed judgmental decisions
polish seed  <target> [--output=dir] [--force] [--ignore=a,b] [--summary]   # Generate a draft tokens.css + tokens.seed.json from literal clusters
polish vocab <target|--starter=brand> [--summary]   # Read root tokens (or a brand starter) as a structured vocab (read-only)
polish instructions [<target>]                        # Print the token contract text for pasting into an AI tool (read-only)
polish preflight <file> [--vocab=dir] [--summary]     # Check a file's hardcoded literals against a vocab; exit 1 if drift (read-only)
polish doctor [--install] [--summary]      # Check optional deps; --install auto-installs missing ones
polish explain <finding-type>              # Explain what a finding type means and how to fix it
polish mcp                       # Start MCP server (JSON-RPC over stdin/stdout)
```

`--summary` prints a human-readable summary instead of raw JSON. Findings are color-coded by severity on a TTY.

**The mechanical/judgmental split is the core idea:** of the 13 finding types, only `duplicate-value` can be auto-fixed, and only after you explicitly confirm the canonical token (`--canonical secondary=primary`, an alias decision, or the wizard). The first declaration is only a suggestion. Everything else is surfaced with a clear explanation — the decision stays yours, never silently patched.

## Agent integration

**MCP server** — any AI coding agent (Claude, Qoder, etc.) can drive polish. Add to your MCP config:

```json
{
  "mcpServers": {
    "polish": {
      "command": "npx",
      "args": ["-y", "polish-design-tokens", "mcp"]
    }
  }
}
```

12 tools cover the full loop — `polish_audit`, `polish_seed`, `polish_confirm`-adjacent pipeline tools, the generation-side `polish_vocab` / `polish_preflight`, and the `polish_token_contract` prompt so agents get the contract without pasting it by hand.

**Agent rules** — install the contract straight into your agent's rule files, no copy-paste:

```bash
polish agent init --claude      # .claude/skills/polish/SKILL.md
polish agent init --cursor      # .cursor/rules/polish.mdc
polish agent init --windsurf    # .windsurfrules (managed section)
```

All three files carry the same contract text — `polish init --agent=<platform>` writes them in one step alongside the onboarding. Re-running a managed file replaces only the polish section; the Claude/Cursor rule files are refused without `--force`.

**Install prompt** — for non-technical users, paste this into any AI chat and the agent installs and audits for you:

```text
Please help me audit the design tokens in my project using the "polish" tool.

1. Install the polish tool globally by running:
   npm install -g polish-design-tokens

2. Run an audit on my project directory at:
   [PASTE YOUR PROJECT PATH HERE]

3. Report what you find in plain language a designer can understand:
   - What token problems exist (hardcoded colors, duplicate values,
     dangling references, conflicts, etc.)
   - Which issues can be auto-fixed and which need my decision
   - A clear summary — not raw JSON

Do NOT apply any fixes or modify any files. Install, audit, and report only.
```

## How it works, and boundaries

- **Read-only by default** — `audit`, `check`, `vocab`, `instructions`, `preflight` never write files.
- **Human in the loop** — `init` only prepares files (`AGENTS.md`, `tokens.css`, rule files) and never touches source style files; `confirm` is the only path that rewrites source, and it only applies decisions you've confirmed. Every write is backed up (`.backup`) and a failed run rolls back.
- **Static analysis, no runtime** — scans CSS/SCSS/LESS/HTML/JS/TS/Vue/Svelte source. Runtime measurement is available via the exported `measure()` function for `runtime-drift` and `hardcoded` findings.
- **What it doesn't do** — no SaaS or hosted dashboard, no general-purpose linter (Stylelint handles syntax; polish handles token *relationships*), no telemetry, no LLM middleware. One tool, one job: make AI-generated pages maintainable.

## Installation

```bash
npm install -g polish-design-tokens      # global CLI
npm install polish-design-tokens --save-dev   # as a project dependency
```

Requires Node.js ≥ 18. Works offline — no runtime dependencies.

## Optional skills

`polish doctor` reports which optional skills enhance the experience — none are required for token auditing:

| Skill / Tool | What It Does |
|---|---|
| `awesome-design-md` | 54 DESIGN.md files from brands like Vercel, Stripe, Linear, Notion — powers `polish_style_lookup` |
| `dembrandt` | Design token analysis and classification — complementary to polish's audit |
| `taste` | Frontend art direction — informs judgmental findings |
| `impeccable` | Production-grade frontend generation using your tokens |

## Interactive wizard

Run `polish` with no arguments for a guided audit → plan → confirm → diff → apply pipeline with confirmation prompts at every step. No JSON files, no flags to remember. The wizard never modifies files until you confirm at the apply step.

## The pipeline

```
findings.json → [polish plan] → plan.json → [polish diff] → patches.json → [polish apply] → files
```

- **Plan** classifies findings as mechanical (auto-fixable after any required canonical decision) or judgmental (needs a decision), ranked by priority.
- **Diff** generates patches only for mechanical items.
- **Apply** executes with backup protection — all-or-nothing: a failed run rolls back every file written.

## Node.js API

```javascript
import { audit, runPipeline, seed, preflight, createDemo, init, agentInit } from 'polish-design-tokens';

const { graph, findings, plan, patches } = runPipeline('./my-project', [], null, {
  canonical: { '--heading': '--text' } // optional: confirm duplicate-value fixes
});

const demo = createDemo();                    // write the sample project (the demo command's fixture)
const initResult = await init('./my-project'); // one-command onboarding: detect mode, write contract (+ draft tokens)
const agentResult = await agentInit('./my-project', { platforms: ['claude', 'cursor'] });
```

TypeScript definitions are bundled — no `@types` package needed. Full signatures: [docs/api-reference.md](docs/api-reference.md).

### Format support

| File Type | Extensions | What is Extracted |
|-----------|-----------|-------------------|
| CSS | `.css` | All `--name: value` declarations and `var(--name)` references |
| SCSS / LESS | `.scss`, `.less` | Same as CSS |
| HTML | `.html`, `.htm` | `<style>` blocks, inline `style=""` attributes, `<script>` style objects |
| JavaScript / TypeScript | `.js`, `.ts`, `.jsx`, `.tsx`, `.mjs`, `.cjs` | Inline style objects and `setProperty()` calls; JSX text content is ignored |
| Vue / Svelte | `.vue`, `.svelte` | `<template>` inline styles, `<script>` style objects, `<style>` blocks |

`node_modules`, `dist`, `.git`, and other build directories are skipped automatically.

## What it finds

**Mechanical (auto-fixed by `polish diff` + `polish apply` after canonical confirmation):**

- **`duplicate-value`** — two or more token names share the same value. Fix: secondary tokens alias the explicitly confirmed primary. Without `--canonical`, an alias decision, or wizard confirmation, it stays a suggestion and produces no patch.

**Judgmental (flagged for human review):** `conflict`, `dangling`, `orphan`, `namespace`, `hardcoded`, `runtime-drift`, `cascade-override`, `state-variation`, `theme-variation`, `dynamic-variable`, `literal-cluster` (repeated literal values — token candidates, the entry point for `polish seed`).

Run `polish explain <type>` for a plain-language explanation of any finding type.

## Troubleshooting

- **`polish apply` reports `before text not found`** — the patch's `before` doesn't match the file exactly. Check the `.backup` file and regenerate patches from a fresh audit.
- **`polish_style_lookup` returns `found: false`** — pass a `brand` parameter (e.g. `"linear"`) to use bundled brand data.
- **`runtime-drift` / `hardcoded` findings appear with no data** — these need a `RuntimeObservation` from `measure()`; static scans won't produce them.
- **Large projects scan slowly** — the scanner is zero-dependency and single-threaded; use `--ignore=` to exclude directories.

## Examples

- [`examples/walkthrough/`](https://github.com/maxdeng007/polish-design-tokens/tree/main/examples/walkthrough/) — a complete, runnable pipeline walkthrough with real outputs.
- [`examples/legacy-token-audit/noah-sample/`](https://github.com/maxdeng007/polish-design-tokens/tree/main/examples/legacy-token-audit/noah-sample/) — an archived rich test case covering all finding types.

## License

MIT
