/**
 * confirm.js — resolve designer decisions into patches.
 *
 * Turns human-confirmed judgmental decisions (delete / alias / rename /
 * tokenize) into the same patch shape diff.js produces, so they flow
 * through apply() with backup protection. The designer decides *what*;
 * this module figures out *where* by looking up token locations in the
 * DeclarationGraph from scan().
 *
 * Decisions with no resolvable target are not silently dropped — they
 * are reported in `unmatched` ({ decision, reason }) so the CLI can
 * surface them and exit non-zero.
 *
 * Delete patches embed the declaration's original line text (`before`) so
 * apply() can refuse stale deletes: if the file changed after the patch
 * was generated, the line no longer matches and the delete is skipped
 * instead of removing the wrong line.
 *
 * Tokenize patches substitute literal occurrences with var(${to}). All
 * substitutions on the same file+line — across every tokenize decision —
 * are merged into ONE replace patch per line, so apply() never sees two
 * patches whose `before` is identical. Each substitution is positional:
 * an occurrence is rewritten only when the nearest preceding property
 * declaration on its line carries the decision's kind, so same-value
 * occurrences under different properties (24px as padding and as
 * font-size) keep their own tokens instead of one token winning both.
 * One `add` patch is appended per undeclared `to` target in tokens.css.
 * Two decisions mapping the same value AND kind to different token names,
 * or two decisions with different values mapping to the same token name,
 * are ambiguous and refuse the whole run. Same value under different
 * kinds (e.g. 24px as padding and as font-size) is NOT ambiguous — the
 * kinds split them.
 */

import fsSync from 'fs';
import path from 'path';

import { normalizeLiteral, LITERAL_PROPS, normalizeProp } from './lib/parse.js';

/** Resolve a graph file path against the scan target, mirroring apply(). */
function resolveFile(file, target) {
  return path.isAbsolute(file) ? file : path.resolve(target, file);
}

/**
 * Read the current text of a declaration line. Returns null when the file
 * can't be read or the line no longer mentions the token — either means the
 * scan data is stale and no delete patch should be generated.
 */
function readDeclarationLine(file, line, token, target) {
  try {
    const lines = fsSync.readFileSync(resolveFile(file, target), 'utf8').split('\n');
    const current = lines[line - 1];
    if (current === undefined || !current.includes(token)) return null;
    return current;
  } catch {
    return null;
  }
}

/** Read the exact current text of a file line, or null when unavailable. */
function readLineText(file, line, target) {
  try {
    return fsSync.readFileSync(resolveFile(file, target), 'utf8').split('\n')[line - 1];
  } catch {
    return null;
  }
}

/** 1-based line of the closing brace of the :root block in tokens.css, or
 *  null when the file or the block can't be found (caller falls back to EOF). */
function findRootCloseLine(target) {
  try {
    const lines = fsSync.readFileSync(path.join(target, 'tokens.css'), 'utf8').split('\n');
    const open = lines.findIndex(l => /^\s*:root\s*\{/.test(l));
    if (open === -1) return null;
    for (let i = open + 1; i < lines.length; i++) {
      if (/^\s*\}/.test(lines[i])) return i + 1;
    }
  } catch {}
  return null;
}

/** Escape regex metacharacters in a literal string. */
function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Property spellings for anchor matching: every LITERAL_PROPS property in
 * kebab and camelCase spelling (JS style objects), longest first so
 * `background-color` wins over `background`.
 */
const PROP_ALT = [...LITERAL_PROPS.keys()]
  .flatMap(p => [p, p.replace(/-([a-z])/g, (_, c) => c.toUpperCase())])
  .sort((a, b) => b.length - a.length)
  .map(escapeRegex)
  .join('|');

/**
 * Property anchors for positional tokenize substitution. Both forms feed
 * literals into the graph, so both need an anchor: a `prop: value`
 * declaration (CSS, JS style objects) captured in group 1, or a
 * `setProperty('prop', value)` call captured in group 3. The setProperty
 * branch ends right after the value argument's opening quote (group 4).
 */
const ANCHOR_RE = new RegExp(
  '(?:(?<![\\w-])(' + PROP_ALT + ')\\s*:' +
    '|setProperty\\s*\\(\\s*(["\'])(' + PROP_ALT + ')\\2\\s*,\\s*(["\']))',
  'gi'
);

/**
 * Resolve decisions into patches and unmatched reports.
 *
 * @param {Array} decisions — [{action, token|from|value, to}]
 * @param {DeclarationGraph} graph — output of scan()
 * @param {string} [target] — directory graph file paths resolve against
 *   (defaults to `process.cwd()`).
 * @returns {{ patches: Array, unmatched: Array }} patches:
 *   [{type, file, line, before, after, reason, findingId}];
 *   unmatched: [{ decision, reason }]
 */
export function confirm(decisions, graph, target = process.cwd()) {
  const patches = [];
  const unmatched = [];
  const decls = graph.declarations || [];
  const refs = graph.references || [];
  const literals = graph.literals || [];
  const declared = new Set(decls.map(d => d.name));

  // Ambiguity pre-check (spec §4.5.3): two decisions mapping the same value
  // AND kind to different names refuse the entire run. The reverse — two
  // decisions with different values mapping to the same name — is equally
  // ambiguous: the declaration can only hold one value, so the other
  // literal's var() references would silently resolve to the wrong value.
  // Refuse the whole run in that case too.
  const tokenTargetByValue = new Map();
  const valueByTokenTarget = new Map();
  for (const d of decisions) {
    if (d.action !== 'tokenize') continue;
    if (typeof d.to !== 'string' || !d.to.startsWith('--')) {
      unmatched.push({ decision: d, reason: `invalid token name "${d.to}" — must start with "--"` });
      continue;
    }
    const key = `${d.kind || ''} ${normalizeLiteral(d.value)}`;
    if (tokenTargetByValue.has(key) && tokenTargetByValue.get(key) !== d.to) {
      throw new Error(
        `Ambiguous tokenize decisions: value ${d.value} maps to both ` +
        `${tokenTargetByValue.get(key)} and ${d.to} — refusing the run`
      );
    }
    tokenTargetByValue.set(key, d.to);
    if (valueByTokenTarget.has(d.to) && valueByTokenTarget.get(d.to) !== key) {
      throw new Error(
        `Ambiguous tokenize decisions: token ${d.to} maps to both ` +
        `${valueByTokenTarget.get(d.to)} and ${key} — refusing the run`
      );
    }
    valueByTokenTarget.set(d.to, key);
  }
  const needsAdd = new Set(
    [...tokenTargetByValue.values()].filter(to => !declared.has(to))
  );
  const tokensCssMissing = !fsSync.existsSync(path.join(target, 'tokens.css'));
  // Substitutions from every tokenize decision, grouped by file+line so each
  // line composes exactly ONE replace patch (merged across decisions).
  const tokenizeGroups = new Map();
  // Undeclared `to`s that actually tokenized: to -> first literal value seen.
  const pendingAdds = new Map();

  for (const d of decisions) {
    switch (d.action) {
      case 'delete': {
        const decl = decls.find(x => x.name === d.token);
        if (!decl) {
          unmatched.push({ decision: d, reason: `no declaration found for ${d.token}` });
          break;
        }
        const before = readDeclarationLine(decl.file, decl.line, d.token, target);
        if (before === null) {
          unmatched.push({ decision: d, reason: `declaration line no longer contains ${d.token}` });
          break;
        }
        patches.push({
          type: 'delete',
          file: decl.file,
          line: decl.line,
          before,
          after: '',
          reason: `delete orphan ${d.token}`,
          findingId: 'orphan'
        });
        break;
      }

      case 'alias': {
        const decl = decls.find(x => x.name === d.from);
        if (!decl) {
          unmatched.push({ decision: d, reason: `no declaration found for ${d.from}` });
          break;
        }
        patches.push({
          type: 'replace',
          file: decl.file,
          line: decl.line,
          before: decl.raw,
          after: `var(${d.to})`,
          reason: `${d.from} → alias ${d.to}（${decl.raw}）`,
          findingId: 'duplicate-value'
        });
        break;
      }

      case 'rename': {
        const files = new Set();
        for (const x of decls) if (x.name === d.from) files.add(x.file);
        for (const r of refs) if (r.name === d.from) files.add(r.file);
        if (files.size === 0) {
          unmatched.push({ decision: d, reason: `no files reference ${d.from}` });
          break;
        }
        for (const file of files) {
          patches.push({
            type: 'rewrite',
            file,
            line: null,
            before: d.from,
            after: d.to,
            reason: `rename ${d.from} → ${d.to}`,
            findingId: 'namespace'
          });
        }
        break;
      }

      case 'tokenize': {
        // Invalid token names were already reported during the pre-check;
        // skip them here so no patches are generated for a rejected decision.
        if (typeof d.to !== 'string' || !d.to.startsWith('--')) break;
        // Kind constraint: a decision's kind selects which occurrences it
        // may rewrite (same value under different kinds is legal). Decisions
        // without a kind (hand-written / legacy seed files) fall back to the
        // value-only behaviour.
        const occurrences = literals.filter(
          l => l.normalized === normalizeLiteral(d.value) && (l.kind === d.kind || !d.kind)
        );
        if (occurrences.length === 0) {
          unmatched.push({ decision: d, reason: `value ${d.value} not found in re-scan` });
          break;
        }
        if (needsAdd.has(d.to) && tokensCssMissing) {
          unmatched.push({ decision: d, reason: 'tokens.css not found — run polish seed first' });
          break;
        }
        // Same-line merging: accumulate this decision's substitutions into the
        // per-line groups shared by every tokenize decision, so each line
        // composes ONE replace patch (spec §3.1) — apply() never sees two
        // patches whose `before` is identical. Patches are built after the
        // decision loop.
        for (const o of occurrences) {
          const key = o.file + '\u0000' + o.line;
          let group = tokenizeGroups.get(key);
          if (!group) {
            group = { file: o.file, line: o.line, decision: d, subs: [] };
            tokenizeGroups.set(key, group);
          }
          // Dedup by value AND kind: two decisions for the same value under
          // different kinds are distinct substitutions on the same line and
          // must both survive (a value-only key would drop one and let the
          // other's token win both positions). The key is the decision's kind
          // (undefined for legacy kind-less decisions), not the occurrence's.
          if (!group.subs.some(s => s.value === o.value && s.kind === d.kind)) {
            group.subs.push({ value: o.value, kind: d.kind, to: d.to });
          }
        }
        if (needsAdd.has(d.to)) {
          needsAdd.delete(d.to);
          pendingAdds.set(d.to, { value: occurrences[0].value, kind: d.kind });
        }
        break;
      }
    }
  }

  // Compose the merged tokenize patches: one replace patch per file+line
  // applying every substitution collected above, then one add patch per
  // undeclared `to` that tokenized.
  for (const group of tokenizeGroups.values()) {
    const before = readLineText(group.file, group.line, target);
    if (before == null) {
      unmatched.push({ decision: group.decision, reason: `could not read ${group.file}:${group.line}` });
      continue;
    }
    // Positional substitution: every value occurrence on the line belongs to
    // the nearest preceding property declaration (its anchor, segmented by
    // `; , } ) ]`). A kinded sub only rewrites occurrences whose anchor kind
    // matches, so same-value occurrences under different properties keep
    // their own tokens. Legacy kind-less decisions keep value-only
    // behaviour: they claim every occurrence no kinded sub claimed first.
    const anchors = [...before.matchAll(ANCHOR_RE)].map(m => {
      const propText = m[1] || m[3];
      let segStart = m.index + m[0].length;
      if (m[1]) {
        while (segStart < before.length && /\s/.test(before[segStart])) segStart++;
      }
      let segEnd = segStart;
      while (segEnd < before.length && !/[;,}\)\]]/.test(before[segEnd])) segEnd++;
      return { segStart, segEnd, kind: LITERAL_PROPS.get(normalizeProp(propText)) };
    });
    const claimed = new Set();
    const targets = [];
    const subsByKind = group.subs.filter(s => s.kind);
    for (const s of subsByKind) {
      const re = new RegExp('(?<![\\w-])' + escapeRegex(s.value) + '(?![\\w-])', 'g');
      for (const m of before.matchAll(re)) {
        const anchor = anchors.find(a => m.index >= a.segStart && m.index < a.segEnd);
        if (anchor && anchor.kind === s.kind && !claimed.has(m.index)) {
          claimed.add(m.index);
          targets.push({ start: m.index, end: m.index + s.value.length, token: `var(${s.to})` });
        }
      }
    }
    for (const s of group.subs.filter(s => !s.kind)) {
      const re = new RegExp('(?<![\\w-])' + escapeRegex(s.value) + '(?![\\w-])', 'g');
      for (const m of before.matchAll(re)) {
        if (claimed.has(m.index)) continue;
        claimed.add(m.index);
        targets.push({ start: m.index, end: m.index + s.value.length, token: `var(${s.to})` });
      }
    }
    // Apply back-to-front so earlier splices don't shift later offsets.
    targets.sort((a, b) => b.start - a.start);
    let after = before;
    for (const t of targets) {
      after = after.slice(0, t.start) + t.token + after.slice(t.end);
    }
    if (after === before) {
      unmatched.push({ decision: group.decision, reason: `value ${group.subs[0].value} no longer present at ${group.file}:${group.line}` });
      continue;
    }
    patches.push({
      type: 'replace',
      file: group.file,
      line: group.line,
      before,
      after,
      reason: `tokenize ${group.subs.map(s => `${s.value} → ${s.to}`).join(', ')}`,
      findingId: 'literal-cluster'
    });
  }
  for (const [to, entry] of pendingAdds) {
    const { value, kind } = entry;
    // Seed flow: tokens.css already carries a provisional declaration for
    // this value. The name is a seed product (kind-prefixed: ordinal
    // --{kind}-{n} or a semantic --color-{role}(-{variant}) / --{kind}-{step}
    // from P2 naming), so match by kind prefix + value rather than the old
    // ordinal-only shape. Rename it to the chosen name instead of appending
    // a duplicate — the old name would linger in the :root block and an EOF
    // append would put the new one outside any block (invalid CSS). The
    // kind prefix constraint keeps two same-value tokens (e.g. 24px as
    // --space-6 and --font-size-6) from both grabbing the first declaration.
    const provisional = decls.find(
      d => d.file === 'tokens.css' &&
        /^--(color|space|radius|font-size)-/.test(d.name) &&
        normalizeLiteral(d.raw) === normalizeLiteral(value) &&
        (!kind || d.name.startsWith(`--${kind}-`))
    );
    if (provisional) {
      patches.push({
        type: 'rewrite',
        file: 'tokens.css',
        line: null,
        before: provisional.name,
        after: to,
        reason: `rename provisional ${provisional.name} → ${to}`,
        findingId: 'literal-cluster'
      });
      continue;
    }
    patches.push({
      type: 'add',
      file: 'tokens.css',
      line: findRootCloseLine(target),
      after: `  ${to}: ${value};`,
      reason: `declare ${to}`,
      findingId: 'literal-cluster'
    });
  }

  return { patches, unmatched };
}
