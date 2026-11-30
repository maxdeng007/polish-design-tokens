#!/usr/bin/env python3
"""
verify_product.py — acceptance harness for the polish-design-tokens
productization plan (P0: v1.11.1).

Usage:
    python3 verify_product.py                  # npm latest
    python3 verify_product.py 1.11.1
    python3 verify_product.py --src /path/to/polish-mono

Covers the product-level surface added in P0:
  - `polish demo` produces reproducible sample content (the canonical
    acceptance-chain fixture) and its seed chain works
  - README first screens carry the one-line promise and the 30-second path
  - npm description carries the same promise
  - all 12 MCP tool descriptions carry the same promise with schema intact
  - package version and CHANGELOG entry are in sync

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

    # --- README first screens: promise + 30-second path ----------------
    for readme_name, label in [("README.md", "README.md"), ("README.zh-CN.md", "README.zh-CN.md")]:
        text = (pkg / readme_name).read_text(encoding="utf-8")
        head = "\n".join(text.splitlines()[:60])
        results.check(f"{label}: first screen carries the one-line promise",
                      PROMISE in head if readme_name == "README.md" else "AI 生成的页面变成可维护的" in head,
                      head.strip().splitlines()[4][:80] if len(head.strip().splitlines()) > 4 else "")
        results.check(f"{label}: first screen carries the 30-second path (demo)",
                      "demo" in head and ("30" in head),
                      "demo + 30-second section present")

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
    results.check("package version is 1.11.1 (P0 target)", version == "1.11.1", f"version={version}")
    changelog = (repo_root / "CHANGELOG.md").read_text(encoding="utf-8") \
        if (repo_root / "CHANGELOG.md").exists() else ""
    results.check("CHANGELOG has a [1.11.1] entry", "## [1.11.1]" in changelog,
                  "entry present" if "## [1.11.1]" in changelog else "entry missing")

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
