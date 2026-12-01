#!/usr/bin/env python3
"""
verify_product.py — acceptance harness for the polish-design-tokens
productization plan (P0: v1.11.1, P1: v1.12.0, P2: v1.13.0).

Usage:
    python3 verify_product.py                  # npm latest
    python3 verify_product.py 1.13.6
    python3 verify_product.py --src /path/to/polish-mono

Covers the product-level surface:
  P0 — `polish demo` produces reproducible sample content (the canonical
    acceptance-chain fixture), README first screens carry the one-line
    promise and the 30-second path, npm description carries the same
    promise, all 12 MCP tool descriptions carry the same promise with
    schema intact, version and CHANGELOG entry are in sync
  P1 — `polish init` three modes (auto-detected), managed section
    idempotent, no-force refusal listing conflicts, zero source-file
    changes, demo → init → confirm → re-audit chain, and
    `polish agent init` writing semantically identical rule files for
    Claude Code / Cursor / Windsurf
  P2 — semantic auto-naming: seed map entries carry namingConfidence +
    suggestionBasis, the demo fixture yields high-confidence names,
    tokens.css marks only non-high names provisional, confirm surfaces
    medium-confidence names for review, and greenfield
    --starter=polish-default writes the default scale tokens.css

The bridge/generation behavior harnesses (verify_bridge.py /
verify_generation.py) remain the regression gate for the audit pipeline.
"""

import argparse
import json
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile

NODE = "node"
NPM = "npm"

PROMISE = "Make AI-generated pages maintainable"


def run(cmd, cwd=None, check=False):
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if check and p.returncode != 0:
        raise RuntimeError(f"command failed ({p.returncode}): {' '.join(cmd)}\n"
                           f"stdout: {p.stdout[-2000:]}\nstderr: {p.stderr[-2000:]}")
    return p


def acquire(dest, version=None, src=None):
    if src:
        return pathlib.Path(src).resolve()
    dest.mkdir(parents=True, exist_ok=True)
    spec = f"polish-design-tokens@{version}" if version else "polish-design-tokens@latest"
    p = run([NPM, "pack", spec, "--silent"], cwd=dest, check=True)
    tarball = dest / p.stdout.strip().splitlines()[-1].strip()
    run(["tar", "-xzf", str(tarball), "-C", str(dest)], check=True)
    return dest / "package"


class Results:
    def __init__(self):
        self.rows = []

    def check(self, name, ok, evidence=""):
        self.rows.append((name, bool(ok), evidence))
        print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f" — {evidence}" if evidence else ""))

    @property
    def failed(self):
        return [r for r in self.rows if not r[1]]


def tree_files(root):
    return {str(p.relative_to(root)).replace("\\", "/"): p.read_bytes()
            for p in pathlib.Path(root).rglob("*") if p.is_file()}


def verify(pkg, results, repo_root):
    cli = [NODE, str(pkg / "bin" / "polish.mjs")]
    mcp_src = pkg / "src" / "mcp-server.js"
    work = pathlib.Path(tempfile.mkdtemp(prefix="polish-product-"))
    print(f"package: {pkg}\n")

    # --- polish demo: reproducible fixture ------------------------------
    dir_a = work / "demo-a"
    dir_b = work / "demo-b"
    dir_a.mkdir()
    dir_b.mkdir()
    run(cli + ["demo", f"--target={dir_a}"], cwd=work, check=True)
    run(cli + ["demo", f"--target={dir_b}"], cwd=work, check=True)
    files_a, files_b = tree_files(dir_a), tree_files(dir_b)
    results.check("demo: same file set on both runs",
                  sorted(files_a) == sorted(files_b),
                  f"a={sorted(files_a)}, b={sorted(files_b)}")
    identical = files_a.keys() == files_b.keys() and all(
        files_a[k] == files_b[k] for k in files_a)
    results.check("demo: content byte-identical across runs (reproducible)",
                  identical,
                  f"{len(files_a)} files compared")

    # --- demo fixture feeds the seed chain -----------------------------
    seed = run(cli + ["seed", str(dir_a), "--summary"], cwd=work, check=True)
    seed_json = dir_a / "tokens.seed.json"
    tokens_css = dir_a / "tokens.css"
    data = json.loads(seed_json.read_text(encoding="utf-8")) if seed_json.exists() else {}
    results.check("demo: seed chain produces tokens.css + tokens.seed.json",
                  tokens_css.exists() and seed_json.exists() and len(data.get("map", [])) > 0,
                  f"clusters={len(data.get('map', []))}; seed out: {seed.stdout.strip()[:120]}")

    # --- P2: semantic auto-naming on the seed chain ---------------------
    p2_map = data.get("map", [])
    results.check("seed: every map entry carries namingConfidence + suggestionBasis",
                  bool(p2_map) and all(
                      m.get("namingConfidence") in ("high", "medium", "low") and m.get("suggestionBasis")
                      for m in p2_map),
                  f"{len(p2_map)} entries checked")
    high = [m for m in p2_map if m.get("namingConfidence") == "high"]
    results.check("seed: demo fixture yields at least one high-confidence semantic name",
                  bool(high),
                  f"high={[m.get('chosenName') for m in high]}")
    if high:
        css_lines = tokens_css.read_text(encoding="utf-8").splitlines()
        high_line = next(
            (ln for m in high for ln in css_lines if ln.startswith("  " + m["chosenName"] + ":")), None)
        med = [m for m in p2_map if m.get("namingConfidence") == "medium"]
        med_line = next(
            (ln for m in med for ln in css_lines if ln.startswith("  " + m["chosenName"] + ":")), None)
        results.check("seed: tokens.css marks non-high names provisional, high names not",
                      high_line is not None and "provisional" not in high_line
                      and (med_line is None or "provisional" in med_line),
                      f"high: {(high_line or '').strip()[:70]}")

    # --- P1: polish init chain (demo → init → confirm → re-audit) -------
    dir_init = work / "demo-init"
    dir_init.mkdir()
    run(cli + ["demo", f"--target={dir_init}"], cwd=work, check=True)
    before_init = tree_files(dir_init)
    p_init = run(cli + ["init", str(dir_init), "--summary"], cwd=work)
    results.check("init: auto-detects migrate mode on the demo fixture",
                  p_init.returncode == 0 and "migrate" in p_init.stdout,
                  (p_init.stdout.strip().splitlines() or ["no output"])[0][:100])
    generated = {"tokens.css", "tokens.seed.json", "AGENTS.md"}
    results.check("init: migrate writes tokens.css + tokens.seed.json + AGENTS.md",
                  all((dir_init / f).exists() for f in generated), str(sorted(generated)))
    agents_md = (dir_init / "AGENTS.md").read_text(encoding="utf-8")
    results.check("init: AGENTS.md carries a managed section",
                  "<!-- polish:start -->" in agents_md and "<!-- polish:end -->" in agents_md,
                  "markers present")
    after_init = tree_files(dir_init)
    results.check("init: zero source-style files touched (only generated files added)",
                  set(after_init) - set(before_init) == generated
                  and all(after_init[k] == before_init[k] for k in before_init),
                  f"added={sorted(set(after_init) - set(before_init))}")

    p_init2 = run(cli + ["init", str(dir_init), "--summary"], cwd=work)
    agents_md2 = (dir_init / "AGENTS.md").read_text(encoding="utf-8")
    results.check("init: managed section is idempotent across re-runs (now generate mode)",
                  agents_md2 == agents_md and "generate" in p_init2.stdout,
                  "AGENTS.md byte-identical after re-run")

    p_refuse = run(cli + ["init", str(dir_init), "--mode=migrate", "--summary"], cwd=work)
    results.check("init: refuses existing files without --force and lists conflicts",
                  p_refuse.returncode == 1 and "Refusing to overwrite" in p_refuse.stderr
                  and "tokens.css" in p_refuse.stderr and "tokens.seed.json" in p_refuse.stderr,
                  (p_refuse.stderr.strip().splitlines() or ["no stderr"])[0][:100])
    p_force = run(cli + ["init", str(dir_init), "--mode=migrate", "--force", "--summary"], cwd=work)
    results.check("init: --force overwrites existing files",
                  p_force.returncode == 0 and "migrate" in p_force.stdout,
                  "force run succeeded")

    p_confirm = run(cli + ["confirm", str(dir_init / "tokens.seed.json"),
                           f"--target={dir_init}", "--summary"], cwd=work)
    results.check("init chain: confirm applies the seeded decisions",
                  p_confirm.returncode == 0 and "applied" in p_confirm.stdout,
                  (p_confirm.stdout.strip().splitlines() or ["no output"])[0][:100])
    init_map = json.loads((dir_init / "tokens.seed.json").read_text(encoding="utf-8")).get("map", [])
    has_medium = any(m.get("namingConfidence") == "medium" for m in init_map)
    results.check("init chain: confirm surfaces medium-confidence names for review",
                  ("medium-confidence" in p_confirm.stdout) if has_medium else True,
                  f"medium entries={sum(1 for m in init_map if m.get('namingConfidence') == 'medium')}")
    p_check = run(cli + ["check", str(dir_init), "--summary"], cwd=work)
    results.check("init chain: re-audit is clean of literal clusters",
                  p_check.returncode == 0 and "literal-cluster" not in p_check.stdout,
                  f"exit={p_check.returncode}")

    # --- v1.13.1: content-level E2E assertions (fix regression gate) ----
    # These read the post-confirm source files directly, so a re-audit that
    # reports "clean" while literals remain cannot pass.
    card_jsx = (dir_init / "components" / "Card.jsx").read_text(encoding="utf-8")
    leftover = re.findall(
        r"(backgroundColor|borderColor|borderRadius|fontSize):\s*'(?!var\(--)[^']*'", card_jsx)
    tokenized = re.findall(
        r"(backgroundColor|borderColor|borderRadius|fontSize):\s*'var\(--", card_jsx)
    results.check("E2E: JSX camelCase style props fully tokenized",
                  not leftover and len(tokenized) == 4,
                  f"leftover={leftover}, var()-refs={len(tokenized)}/4")
    index_html = (dir_init / "index.html").read_text(encoding="utf-8")
    results.check("E2E: font-size does not reference a space token",
                  "font-size: var(--space-" not in index_html,
                  "no font-size → var(--space-*) reference in index.html")

    # --- v1.13.2: same-line same-value different-kind stays distinct ----
    # A line carrying the same literal under two properties must produce two
    # tokens, each applied to its own occurrence — not one token winning both.
    dir_sl = work / "sameline"
    dir_sl.mkdir()
    (dir_sl / "a.css").write_text(
        ".x { padding: 24px; font-size: 24px; }\n.y { padding: 24px; font-size: 24px; }\n",
        encoding="utf-8")
    p_sl_init = run(cli + ["init", str(dir_sl), "--summary"], cwd=work)
    p_sl_confirm = run(cli + ["confirm", str(dir_sl / "tokens.seed.json"),
                              f"--target={dir_sl}", "--summary"], cwd=work)
    sl_css = (dir_sl / "a.css").read_text(encoding="utf-8")
    results.check("E2E: same-line same-value different-kind stays distinct",
                  p_sl_init.returncode == 0 and p_sl_confirm.returncode == 0
                  and "padding: var(--space-" in sl_css
                  and "font-size: var(--font-size-" in sl_css
                  and "padding: var(--font-size-" not in sl_css
                  and "font-size: var(--space-" not in sl_css,
                  f"exit={p_sl_init.returncode}/{p_sl_confirm.returncode}; "
                  f"css={sl_css.strip()[:90]}")

    # --- v1.13.3: setProperty literals get an anchor too ----------------
    # v1.13.2 anchored only `prop:` declarations, so a setProperty('padding',
    # '24px') value matched no anchor and the whole decision went unmatched.
    # Both forms must tokenize, on their own line and mixed with style objects.
    dir_sp = work / "setproperty"
    dir_sp.mkdir()
    (dir_sp / "a.js").write_text(
        "const s = { padding: '24px', fontSize: '24px' };\n"
        "el.style.setProperty('padding', '24px'); el.style.setProperty('font-size', '24px');\n",
        encoding="utf-8")
    p_sp_init = run(cli + ["init", str(dir_sp), "--summary"], cwd=work)
    p_sp_confirm = run(cli + ["confirm", str(dir_sp / "tokens.seed.json"),
                              f"--target={dir_sp}", "--summary"], cwd=work)
    sp_js = (dir_sp / "a.js").read_text(encoding="utf-8")
    results.check("E2E: setProperty literals are tokenized (no unmatched)",
                  p_sp_init.returncode == 0 and p_sp_confirm.returncode == 0
                  and "padding: 'var(--space-" in sp_js
                  and "fontSize: 'var(--font-size-" in sp_js
                  and "setProperty('padding', 'var(--space-" in sp_js
                  and "setProperty('font-size', 'var(--font-size-" in sp_js
                  and "'24px'" not in sp_js,
                  f"exit={p_sp_init.returncode}/{p_sp_confirm.returncode}; js={sp_js.strip()[:90]}")

    # --- v1.13.4: spaced functional colors + named-color normalization --\n    # extractLiterals previously split values on whitespace before matching,\n    # so spaced rgb()/rgba() notations were torn apart and silently
    # dropped (worst form: a project with only spaced functional colors was
    # reported greenfield with a clean exit).
    dir_fc = work / "funccolors"
    dir_fc.mkdir()
    (dir_fc / "a.css").write_text(
        ".a { color: #fff; }\n.b { color: #fff; }\n"
        ".c { color: rgba(0 0 0 .5); }\n.d { color: rgba(0 0 0 .5); }\n",
        encoding="utf-8")
    p_fc_init = run(cli + ["init", str(dir_fc), "--summary"], cwd=work)
    p_fc_confirm = run(cli + ["confirm", str(dir_fc / "tokens.seed.json"),
                              f"--target={dir_fc}", "--summary"], cwd=work)
    fc_css = (dir_fc / "a.css").read_text(encoding="utf-8")
    fc_seed = json.loads((dir_fc / "tokens.seed.json").read_text(encoding="utf-8"))
    fc_values = {m["value"] for m in fc_seed.get("map", [])}
    results.check("E2E: spaced functional colors are collected",
                  p_fc_init.returncode == 0 and p_fc_confirm.returncode == 0
                  and {"#fff", "rgba(0 0 0 .5)"} <= fc_values
                  and "rgba(0 0 0 .5)" not in fc_css,
                  f"exit={p_fc_init.returncode}/{p_fc_confirm.returncode}; "
                  f"seed values={sorted(fc_values)}; css={fc_css.strip()[:90]}")

    dir_fo = work / "funccolors-only"
    dir_fo.mkdir()
    (dir_fo / "a.css").write_text(
        "a { color: rgba(0, 0, 0, .5); }\nb { color: rgba(0, 0, 0, .5); }\n",
        encoding="utf-8")
    p_fo_init = run(cli + ["init", str(dir_fo), "--summary"], cwd=work)
    fo_seed = json.loads((dir_fo / "tokens.seed.json").read_text(encoding="utf-8")) \
        if (dir_fo / "tokens.seed.json").exists() else {}
    results.check("E2E: spaced-only project is not greenfield",
                  p_fo_init.returncode == 0 and "migrate" in p_fo_init.stdout
                  and "greenfield" not in p_fo_init.stdout
                  and len(fo_seed.get("map", [])) >= 1,
                  f"exit={p_fo_init.returncode}; mode line: "
                  f"{(p_fo_init.stdout.strip().splitlines() or ['no output'])[0][:80]}")

    dir_nc = work / "namedcolors"
    dir_nc.mkdir()
    (dir_nc / "a.css").write_text(
        "a { color: white; }\nb { color: white; }\n",
        encoding="utf-8")
    run(cli + ["init", str(dir_nc), "--summary"], cwd=work, check=True)
    nc_seed = json.loads((dir_nc / "tokens.seed.json").read_text(encoding="utf-8"))
    nc_entry = next((v for v in nc_seed.get("values", []) if v.get("value") == "white"), {})
    results.check("E2E: named colors normalize to hex",
                  bool(nc_entry) and nc_entry.get("normalized") == "#ffffff",
                  f"entry={nc_entry.get('value')}→{nc_entry.get('normalized')}")

    # --- v1.13.5: named-color decisions tokenize -------------------------
    # v1.13.4 mapped named colors to hex at collection time but confirm
    # still compared with the global normalizeValue, so a `white` decision
    # never matched its occurrences: partial apply, exit 1, source unchanged.
    dir_nc2 = work / "namedcolors-confirm"
    dir_nc2.mkdir()
    (dir_nc2 / "a.css").write_text(
        "a { color: white; }\nb { color: white; }\n",
        encoding="utf-8")
    p_nc2_init = run(cli + ["init", str(dir_nc2), "--summary"], cwd=work)
    p_nc2_confirm = run(cli + ["confirm", str(dir_nc2 / "tokens.seed.json"),
                               f"--target={dir_nc2}", "--summary"], cwd=work)
    nc2_css = (dir_nc2 / "a.css").read_text(encoding="utf-8")
    results.check("E2E: named-color decisions tokenize",
                  p_nc2_init.returncode == 0 and p_nc2_confirm.returncode == 0
                  and "color: white" not in nc2_css,
                  f"exit={p_nc2_init.returncode}/{p_nc2_confirm.returncode}; "
                  f"css={nc2_css.strip()[:90]}")

    # --- P1: polish agent init — three platforms, one contract --------
    dir_agent = work / "agent-rules"
    dir_agent.mkdir()
    p_agent = run(cli + ["agent", "init", "--claude", "--cursor", "--windsurf",
                         f"--target={dir_agent}", "--summary"], cwd=work)
    claude_md = dir_agent / ".claude" / "skills" / "polish" / "SKILL.md"
    cursor_mdc = dir_agent / ".cursor" / "rules" / "polish.mdc"
    windsurf_rules = dir_agent / ".windsurfrules"
    results.check("agent init: writes all three platform rule files",
                  p_agent.returncode == 0 and all(f.exists() for f in [claude_md, cursor_mdc, windsurf_rules]),
                  f"exit={p_agent.returncode}")
    for label, f in [("claude", claude_md), ("cursor", cursor_mdc), ("windsurf", windsurf_rules)]:
        text = f.read_text(encoding="utf-8")
        results.check(f"agent init: {label} rule carries the contract semantics",
                      "never raw literals" in text and "polish preflight" in text,
                      "contract + verify step present")
    results.check("agent init: claude file is SKILL.md with frontmatter",
                  claude_md.read_text(encoding="utf-8").startswith("---\nname: polish"),
                  "frontmatter present")
    results.check("agent init: cursor file is .mdc with frontmatter + globs",
                  cursor_mdc.read_text(encoding="utf-8").startswith("---\n") and "globs:" in cursor_mdc.read_text(encoding="utf-8"),
                  "frontmatter + globs present")
    results.check("agent init: windsurf file uses a managed section",
                  "<!-- polish:start -->" in windsurf_rules.read_text(encoding="utf-8"),
                  "markers present")

    dir_agent2 = work / "agent-init"
    dir_agent2.mkdir()
    p_agent2 = run(cli + ["init", str(dir_agent2), "--agent=claude", "--summary"], cwd=work)
    results.check("init: --agent=claude also writes the Claude rule file",
                  p_agent2.returncode == 0
                  and (dir_agent2 / ".claude" / "skills" / "polish" / "SKILL.md").exists(),
                  "SKILL.md written by init")

    # --- P2: greenfield --starter=polish-default writes the default system ---
    dir_gf = work / "greenfield"
    dir_gf.mkdir()
    p_gf = run(cli + ["init", str(dir_gf), "--mode=greenfield",
                      "--starter=polish-default", "--summary"], cwd=work)
    gf_css = (dir_gf / "tokens.css").read_text(encoding="utf-8") \
        if (dir_gf / "tokens.css").exists() else ""
    results.check("init: greenfield --starter=polish-default writes the default scale tokens.css",
                  p_gf.returncode == 0
                  and "--space-2: 8px;" in gf_css and "--space-4: 16px;" in gf_css
                  and "--radius-4: 8px;" in gf_css and "--font-size-2: 14px;" in gf_css,
                  f"exit={p_gf.returncode}")
    results.check("init: polish-default tokens.css ships the colour semantic layer (names only)",
                  "--color-surface-card" in gf_css and "#ffffff" not in gf_css,
                  "variant example + no colour values baked in")
    results.check("init: greenfield result reports the polish-default starter",
                  "polish-default" in p_gf.stdout,
                  (p_gf.stdout.strip().splitlines() or ["no output"])[0][:100])

    # --- README first screens: promise + 30-second path ----------------
    for readme_name, label in [("README.md", "README.md"), ("README.zh-CN.md", "README.zh-CN.md")]:
        text = (pkg / readme_name).read_text(encoding="utf-8")
        head = "\n".join(text.splitlines()[:60])
        results.check(f"{label}: first screen carries the one-line promise",
                      PROMISE in head if readme_name == "README.md" else "AI 生成的页面变成可维护的" in head,
                      head.strip().splitlines()[4][:80] if len(head.strip().splitlines()) > 4 else "")
        results.check(f"{label}: first screen carries the 30-second path (init/demo)",
                      "init" in head and ("30" in head),
                      "init + 30-second section present")

    # --- npm description ----------------------------------------------
    pkg_json = json.loads((pkg / "package.json").read_text(encoding="utf-8"))
    results.check("npm description carries the one-line promise",
                  PROMISE.lower() in pkg_json.get("description", "").lower(),
                  f"description={pkg_json.get('description', '')[:90]}")

    # --- MCP: 12 tools, descriptions unified, schema intact ------------
    mcp_text = mcp_src.read_text(encoding="utf-8")
    tools_section = mcp_text.split("const toolDefinitions = [", 1)[-1].split("const promptDefinitions", 1)[0]
    tool_count = tools_section.count("name: 'polish_")
    results.check("MCP: still 12 tools (schema surface unchanged)",
                  tool_count == 12, f"count={tool_count}")
    # Each tool object starts with `name: 'polish_x'`; its description is the
    # next `description:` line. Parameter-level descriptions live deeper in
    # the object and must not count.
    tool_descriptions = []
    lines = tools_section.splitlines()
    for i, ln in enumerate(lines):
        if re.match(r"\s*name: 'polish_", ln) and i + 1 < len(lines):
            m = re.match(r"\s*description: '((?:[^'\\]|\\.)*)'", lines[i + 1])
            tool_descriptions.append(m.group(1) if m else "")
    unified = len(tool_descriptions) == 12 and all("AI-generated" in d for d in tool_descriptions)
    results.check("MCP: all 12 tool descriptions carry the same promise",
                  unified,
                  f"{len(tool_descriptions)} tool descriptions checked, "
                  f"missing={[d[:40] for d in tool_descriptions if 'AI-generated' not in d]}")
    results.check("MCP: every tool retains inputSchema (description-only change)",
                  tools_section.count("inputSchema") >= 12,
                  f"inputSchema occurrences={tools_section.count('inputSchema')}")

    # --- version / CHANGELOG sync --------------------------------------
    version = pkg_json.get("version")
    results.check("package version is 1.13.6 (v1.13.6 target)", version == "1.13.6", f"version={version}")
    exports = pkg_json.get("exports", {})
    subpath_types = all(
        isinstance(v, dict) and "types" in v and "default" in v
        for v in exports.values())
    results.check("E2E: all export subpaths carry types",
                  len(exports) == 17 and subpath_types,
                  f"{len(exports)} subpaths, missing types="
                  f"{[k for k, v in exports.items() if not (isinstance(v, dict) and 'types' in v)]}")
    changelog = (repo_root / "CHANGELOG.md").read_text(encoding="utf-8") \
        if (repo_root / "CHANGELOG.md").exists() else ""
    results.check("CHANGELOG has a [1.13.6] entry", "## [1.13.6]" in changelog,
                  "entry present" if "## [1.13.6]" in changelog else "entry missing")
    skill_md = pkg / "skills" / "polish" / "SKILL.md"
    results.check("package ships skills/polish/SKILL.md (npm users get the skill)",
                  skill_md.exists(),
                  "SKILL.md present" if skill_md.exists() else "missing from package")

    print(f"\nworkdir: {work}")
    return work


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("version", nargs="?")
    ap.add_argument("--src", help="verify a local polish-mono checkout instead of npm")
    ap.add_argument("--repo-root", help="repo root holding CHANGELOG.md (default: --src parent's parent)")
    ap.add_argument("--keep", action="store_true")
    args = ap.parse_args()

    if args.src:
        pkg = pathlib.Path(args.src).resolve()
        repo_root = pathlib.Path(args.repo_root).resolve() if args.repo_root \
            else pkg.parent
    else:
        work_root = pathlib.Path(tempfile.mkdtemp(prefix="polish-prod-pkg-"))
        print(f"acquiring: {args.version or 'latest'}\n")
        pkg = acquire(work_root, version=args.version)
        repo_root = work_root
        pkg_work = work_root
    results = Results()
    kept = []
    try:
        kept.append(verify(pkg, results, repo_root))
    except Exception as exc:
        print(f"\nHARNESS ERROR: {exc}", file=sys.stderr)
        results.check("harness completed", False, str(exc)[:200])
    print("\n" + "=" * 72)
    total, failed = len(results.rows), len(results.failed)
    print(f"RESULT: {total - failed}/{total} checks passed"
          + (f" — {failed} FAILED" if failed else " — ALL PASS"))
    for name, _, ev in results.failed:
        print(f"  FAIL: {name} — {ev}")
    if args.keep:
        print(f"\nkept: {kept}")
    else:
        for p in kept:
            shutil.rmtree(p, ignore_errors=True)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
