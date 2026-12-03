/**
 * cross — the judgement layer.
 *
 * Takes the FACTS from scan (and optionally the observations from measure)
 * and decides what is actually wrong. scan never judges; cross never parses.
 */

import { normalizeLiteral, isAlias, isKeyword } from './lib/parse.js';
import { severityOf } from './findings.js';
import { suggestName } from './naming.js';

const STATE_CLASS_RE = /^(is|has)[-_]|(^|[-_])(active|selected|disabled|hover|focus|open|closed|full|tight|empty|loading|error|warn|ok|done|on|off|muted|dim)([-_]|$)/i;

/**
 * Token families that describe a category of a design system rather than a
 * competing namespace. `--color-*` next to `--space-*` is normal; `--bg-*`
 * next to `--color-*` may be two color naming conventions and still needs
 * review. Category families are only flagged when a custom family overlaps
 * their value kinds.
 */
const CATEGORY_FAMILIES = new Set([
  'color', 'space', 'spacing', 'font', 'radius', 'shadow', 'duration',
  'easing', 'z', 'breakpoint', 'breakpoints', 'screen', 'screens', 'size',
  'gap', 'opacity', 'width', 'height', 'weight', 'leading', 'tracking',
  'elevation', 'motion', 'container', 'blur', 'inset', 'typography',
  'layout', 'grid', 'flex', 'position'
]);

/** Split a selector into its component classes so we can spot state modifiers. */
function selectorClasses(selector) {
  if (!selector) return [];
  const first = String(selector).split(',')[0].trim();
  return (first.match(/\.[A-Za-z0-9_-]+/g) || []).map(c => c.slice(1));
}

/**
 * Do two selectors differ only by state modifiers?
 * .ev-seat  vs  .ev-seat.is-tight  → yes
 */
function isStateVariant(a, b) {
  const ca = selectorClasses(a);
  const cb = selectorClasses(b);
  if (!ca.length || !cb.length) return false;
  const setA = new Set(ca);
  const setB = new Set(cb);
  const extra = [...setB].filter(c => !setA.has(c)).concat([...setA].filter(c => !setB.has(c)));
  if (!extra.length) return false;
  return extra.every(c => STATE_CLASS_RE.test(c));
}

/**
 * Family of a token name: --nm-color-bg → nm, --wine → wine.
 * A single-segment name is a family of one, so --wine and --orange count as
 * different families while --wine and --wine-soft stay together.
 */
function familyOf(name) {
  const parts = String(name).replace(/^--/, '').split('-').filter(Boolean);
  return parts.length ? parts[0] : '';
}

/**
 * Cluster literal occurrences by kind + normalized value (spec §6.3).
 * The kind is part of the key: the same value used by different properties
 * (e.g. 24px as padding and as font-size) must stay separate clusters —
 * merging them would name one semantics and leak it into the other.
 * Reports clusters with a total count >= 2. Suggested names come from
 * suggestName() (semantic when the confidence gate allows, ordinal
 * --{kind}-{ordinal} otherwise); ordinals number every cluster of a kind
 * in sorted order, so they stay deterministic and P1-identical.
 * Names are provisional — values are never baked into them.
 */
function clusterLiterals(literals, existingNames) {
  const byKey = new Map();
  for (const l of literals || []) {
    if (!l || !l.normalized || !l.kind) continue;
    const key = `${l.kind} ${l.normalized}`;
    if (!byKey.has(key)) {
      byKey.set(key, { value: l.value, normalized: l.normalized, kind: l.kind, occurrences: [] });
    }
    byKey.get(key).occurrences.push(l);
  }
  const clusters = [...byKey.values()].filter(c => c.occurrences.length >= 2);
  clusters.sort((a, b) => a.kind.localeCompare(b.kind) || a.normalized.localeCompare(b.normalized));
  const existing = existingNames instanceof Set ? existingNames : new Set(existingNames || []);
  const taken = new Set(existing);
  const byKind = new Map();
  for (const c of clusters) {
    const n = (byKind.get(c.kind) || 0) + 1;
    byKind.set(c.kind, n);
    const files = new Map();
    for (const o of c.occurrences.slice(0, 8)) {   // cap the location listing at 8
      if (!files.has(o.file)) files.set(o.file, []);
      files.get(o.file).push(o.line);
    }
    c.count = c.occurrences.length;
    c.files = [...files.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([file, lines]) => ({ file, lines: [...new Set(lines)].sort((x, y) => x - y) }));

    // Semantic naming with a uniqueness guard: a candidate that collides
    // with an existing token or an earlier cluster's assigned name demotes
    // to the ordinal fallback (spec §3.4.3/§3.4.4). The ordinal itself must
    // also skip taken names — two values can map onto the same scale step.
    const candidate = suggestName(c, { existingNames: existing });
    if (candidate.confidence === 'low' || taken.has(candidate.name)) {
      let name = `--${c.kind}-${n}`;
      let guard = 0;
      while (taken.has(name) && guard++ < 1000) {
        byKind.set(c.kind, byKind.get(c.kind) + 1);
        name = `--${c.kind}-${byKind.get(c.kind)}`;
      }
      c.suggestedName = name;
      c.namingConfidence = 'low';
      c.suggestionBasis = candidate.basis
        + (taken.has(candidate.name) ? `; name ${candidate.name} already assigned` : '');
      taken.add(name);
    } else {
      c.suggestedName = candidate.name;
      c.namingConfidence = candidate.confidence;
      c.suggestionBasis = candidate.basis;
      taken.add(candidate.name);
    }
  }
  return clusters;
}

function sevRank(s) { return { error: 3, warn: 2, info: 1 }[s] || 0; }

/** First reference location for each token name, from graph.references. */
function buildRefMap(graph) {
  const m = new Map();
  for (const r of graph.references || []) {
    if (!m.has(r.name)) m.set(r.name, { file: r.file, line: r.line });
  }
  return m;
}

/** First declaration location for each token name, from graph.declarations. */
function buildDeclMap(graph) {
  const m = new Map();
  for (const d of graph.declarations || []) {
    if (!m.has(d.name)) m.set(d.name, { file: d.file, line: d.line });
  }
  return m;
}

/**
 * @param {object} graph DeclarationGraph from scan
 * @param {object} [observation] RuntimeObservation from measure (optional)
 * @returns {object} AuditReport
 */
function cross(graph, observation, options) {
  const findings = [];
  const push = f => findings.push(f);
  const refMap = buildRefMap(graph);
  const declMap = buildDeclMap(graph);
  const canonicalMap = options && options.canonical && typeof options.canonical === 'object'
    ? options.canonical
    : {};

  /* ---------------------------------------------------------- conflicts */
  for (const c of graph.conflicts || []) {
    const variants = c.variants;

    // 1. Every variant is an integer and every declaration is inline/JS →
    //    a per-element data variable (--product-index: 3), not a token.
    const allInt = variants.every(v => /^-?\d+$/.test(v.value));
    const allInline = variants.every(v => v.origins.every(o => o === 'inline-attribute' || o === 'js-object' || o === 'js-setproperty'));
    if (allInt && allInline && variants.length > 3) {
      push({
        id: 'dynamic-variable',
        severity: severityOf('dynamic-variable'),
        title: `${c.name} has ${variants.length} values — a per-element dynamic variable, not a token`,
        detail: `All come from inline styles or JS objects, with values ${variants.map(v => v.value).slice(0, 6).join(', ')}${variants.length > 6 ? ' …' : ''}. This is a common technique for writing data into CSS variables — not a design token conflict.`,
        evidence: variants[0].locations.slice(0, 3),
        suggestion: 'Keep as-is. If you want to clean up, switch to data-* attributes or CSS counters to avoid confusing data with the token system.'
      });
      continue;
    }

    // 2. Partition by context. A theme-scoped value and a light value are
    //    expected to differ; so is a root value and a selector override.
    //    Only two different values INSIDE the same context are a real conflict.
    const ctxOf = v => (v.themes.length ? 'theme:' + v.themes.join('/') : (v.scopes.includes('root') ? 'root' : 'selector'));
    const groups = new Map();
    for (const v of variants) {
      const k = ctxOf(v);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(v);
    }

    const realConflicts = [...groups.entries()].filter(([, vs]) => vs.length > 1);

    if (realConflicts.length === 0) {
      // Every difference is explained by scope context.
      const kinds = [...groups.keys()];
      const hasTheme = kinds.some(k => k.startsWith('theme:'));
      if (hasTheme) {
        push({
          id: 'theme-variation',
          severity: severityOf('theme-variation'),
          title: `${c.name} has ${variants.length} values across different scopes/themes`,
          detail: variants.map(v => `${v.value} @ ${v.scopes.join('/')}${v.themes.length ? '[' + v.themes.join(',') + ']' : ''}`).join('；'),
          evidence: variants.flatMap(v => v.locations.slice(0, 1)).slice(0, 4),
          suggestion: 'Theme differences are intentional. Consider structuring light/dark pairs into a dedicated theme token group so themes become part of the system rather than scattered exceptions.'
        });
      } else {
        push({
          id: 'cascade-override',
          severity: severityOf('cascade-override'),
          title: `${c.name} is defined separately in ${kinds.join(' and ')} scopes`,
          detail: variants.map(v => `${v.value} @ ${v.scopes.join('/')}`).join('；'),
          evidence: variants.flatMap(v => v.locations.slice(0, 1)).slice(0, 4),
          suggestion: 'Normal CSS cascading override. If overrides are frequent, promote them to dedicated tokens to reduce hidden dependencies.'
        });
      }
      continue;
    }

    for (const [ctxKind, group] of realConflicts) {
      // Within one context, are the differences just state modifiers?
      if (group.length > 1) {
        let allState = true;
        for (let i = 0; i < group.length && allState; i++) {
          for (let j = i + 1; j < group.length && allState; j++) {
            if (!isStateVariant(group[i].selectors[0], group[j].selectors[0])) allState = false;
          }
        }
        if (allState) {
          push({
            id: 'state-variation',
            severity: severityOf('state-variation'),
            title: `${c.name} switches between ${group.length} values by state class`,
            detail: `Selector differences come only from state modifier classes (${[...new Set(group.flatMap(v => v.selectors))].slice(0, 4).join(' / ')}), which is state-color semantics, not a token conflict.`,
            evidence: group.flatMap(v => v.locations.slice(0, 1)).slice(0, 4),
            suggestion: 'Create a dedicated token per state (--seat-color-ok / --seat-color-warn / --seat-color-busy) instead of making one variable carry multiple states.'
          });
          continue;
        }
      }

      // Tailwind v4 sets per-utility variables (--tw-leading, --tw-shadow) in
      // each utility's own selector scope. Same name, different values — but
      // it's the framework's intended pattern, not a conflict.
      const isTailwindInternal = c.name.startsWith('--tw-');
      if (isTailwindInternal && ctxKind === 'selector') {
        push({
          id: 'tailwind-utility-var',
          severity: severityOf('tailwind-utility-var'),
          title: `${c.name} is a Tailwind v4 per-utility variable`,
          detail: `Each Tailwind v4 utility class (.leading-tight, .shadow-md, etc.) sets its own ${c.name} under its own selector. Multiple values are the framework's intended mechanism, not a token conflict.`,
          evidence: group.flatMap(v => v.locations.slice(0, 2)).slice(0, 6),
          suggestion: 'No action needed. If the token surface becomes overwhelming, consider managing them via Tailwind v4\'s @theme directive.'
        });
        continue;
      }

      const severity = ctxKind === 'root' ? severityOf('conflict') : 'warn';
      push({
        id: 'conflict',
        severity,
        title: `${c.name} has ${group.length} different values within the ${ctxKind} scope`,
        detail: group.map(v => `${v.value} (${v.count} occurrences, e.g. ${v.locations[0] ? v.locations[0].file + ':' + v.locations[0].line : '?'})`).join('; '),
        evidence: group.flatMap(v => v.locations.slice(0, 3)).slice(0, 8),
        suggestion: ctxKind === 'root'
          ? 'The root scope should have a single canonical value — merge and reference it everywhere else.'
          : 'Multiple values in the same scope make it hard to tell which one wins — it depends on selector matching order. Merge them or split into separate tokens.'
      });
    }
  }

  /* ----------------------------------------------------------- dangling */
  const danglingList = graph.dangling || [];
  if (danglingList.length) {
    // Group by naming family so a single plugin's incomplete output
    // (e.g. Elementor's --e-*) collapses into one finding instead of
    // drowning the report in N identical-looking entries.
    const byFamily = new Map();
    for (const d of danglingList) {
      const fam = familyOf(d.name);
      if (!fam) { byFamily.set('(no-family)', byFamily.get('(no-family)') || []); byFamily.get('(no-family)').push(d); continue; }
      if (!byFamily.has(fam)) byFamily.set(fam, []);
      byFamily.get(fam).push(d);
    }

    // A family that accounts for >30% of all dangling refs is a cluster:
    // likely one generator's systematic gap, not N independent bugs.
    const threshold = danglingList.length * 0.3;
    const clusteredFam = [...byFamily.entries()].find(([, ds]) => ds.length > threshold);

    if (clusteredFam) {
      const [fam, ds] = clusteredFam;
      const totalRefs = ds.reduce((sum, d) => sum + d.count, 0);
      const firstRef = refMap.get(ds[0].name) || {};
      push({
        id: 'dangling',
        severity: severityOf('dangling'),
        title: `${fam}-* family has ${ds.length} dangling references (${Math.round(ds.length / danglingList.length * 100)}% of all ${danglingList.length})`,
        detail: `The entire naming family is referenced but never declared — this is a systematic gap in the generator, not ${ds.length} independent bugs. The most likely cause is that the component library's page-level styles are generated on demand but output incompletely.`,
        evidence: ds.slice(0, 15).map(d => {
          const loc = refMap.get(d.name) || {};
          return { name: d.name, count: d.count, file: loc.file, line: loc.line };
        }),
        suggestion: `Investigate the ${fam}-* generator configuration and re-export page styles. The remaining ${danglingList.length - ds.length} non-${fam}-* dangling references are listed below.`,
        refCount: totalRefs
      });
      for (const d of danglingList) {
        if (familyOf(d.name) === fam) continue;
        const loc = refMap.get(d.name) || {};
        push({
          id: 'dangling',
          severity: severityOf('dangling'),
          title: `${d.name} is referenced ${d.count} times but never declared`,
          detail: 'References will receive an invalid value (most browsers fall back to the initial/inherited value).',
          evidence: [{ name: d.name, count: d.count, file: loc.file, line: loc.line }],
          suggestion: 'Add a declaration, or change the reference to an existing token.',
          refCount: d.count
        });
      }
    } else {
      for (const d of danglingList) {
        const loc = refMap.get(d.name) || {};
        push({
          id: 'dangling',
          severity: severityOf('dangling'),
          title: `${d.name} is referenced ${d.count} times but never declared`,
          detail: 'References will receive an invalid value (most browsers fall back to the initial/inherited value).',
          evidence: [{ name: d.name, count: d.count, file: loc.file, line: loc.line }],
          suggestion: 'Add a declaration, or change the reference to an existing token.',
          refCount: d.count
        });
      }
    }
  }

  /* ------------------------------------------------------------ orphans */
  const orphanList = graph.orphans || [];
  if (orphanList.length) {
    const byScope = orphanList.reduce((acc, o) => {
      const k = o.scopes.join('/');
      acc[k] = (acc[k] || 0) + 1;
      return acc;
    }, {});
    push({
      id: 'orphan',
      severity: severityOf('orphan'),
      title: `${orphanList.length} tokens are declared but never referenced`,
      detail: 'Distribution by scope: ' + Object.entries(byScope).map(([k, v]) => `${k}: ${v}`).join(', ') + '. A common cause is a shared stylesheet being replaced by another page\'s variable system.',
      evidence: orphanList.slice(0, 10).map(o => {
        const loc = declMap.get(o.name) || {};
        return { name: o.name, declarations: o.declarations, scopes: o.scopes, file: loc.file, line: loc.line };
      }),
      suggestion: 'Review each one: delete it, or have the real consumer reference it.'
    });
  }

  /* --------------------------------------------------------- namespace */
  const families = new Map();
  const familyKinds = new Map();
  for (const d of graph.declarations) {
    const fam = familyOf(d.name);
    if (!fam) continue;
    if (!families.has(fam)) families.set(fam, new Set());
    families.get(fam).add(d.name);
    if (d.resolvedKind && d.resolvedKind !== 'other') {
      if (!familyKinds.has(fam)) familyKinds.set(fam, new Set());
      familyKinds.get(fam).add(d.resolvedKind);
    }
  }

  const customFamilies = [...families.keys()].filter(f => !CATEGORY_FAMILIES.has(f));
  const flaggedFamilies = new Set(customFamilies);

  // A single custom family next to category families is only a namespace
  // problem when it overlaps a category's value kind (e.g. --bg-* colours
  // alongside --color-*). Multiple custom families are always worth review.
  if (customFamilies.length === 1) {
    const custom = customFamilies[0];
    const customKinds = familyKinds.get(custom) || new Set();
    for (const category of families.keys()) {
      if (!CATEGORY_FAMILIES.has(category)) continue;
      const categoryKinds = familyKinds.get(category) || new Set();
      if ([...customKinds].some(k => categoryKinds.has(k))) flaggedFamilies.add(category);
    }
  }

  if (flaggedFamilies.size > 1) {
    const flagged = [...flaggedFamilies];
    push({
      id: 'namespace',
      severity: severityOf('namespace'),
      title: `${flagged.length} naming families coexist`,
      detail: flagged.sort((a, b) => (families.get(b)?.size || 0) - (families.get(a)?.size || 0))
        .map(f => `--${f}-*（${families.get(f).size}）`).join('，'),
      evidence: flagged.map(f => {
        const names = families.get(f);
        const sample = [...names][0];
        const loc = declMap.get(sample) || {};
        return { family: f, tokens: [...names].slice(0, 6), count: names.size, file: loc.file, line: loc.line };
      }),
      suggestion: 'Choose one or two naming families as the primary system, and demote the rest to aliases or phase them out.'
    });
  }

  /* ------------------------------------- same value, different names */
  // Use the raw value, not the resolved one: once a secondary token has been
  // aliased to var(--primary) its resolved value still equals the primary's
  // colour, so the pair would keep showing up as a duplicate. Aliased tokens
  // have a raw value starting with var(--, which isAlias catches.
  const byValue = new Map();
  for (const d of graph.declarations) {
    const v = d.raw;
    if (!v || isAlias(v) || isKeyword(v)) continue;
    const key = normalizeLiteral(v);
    if (!key || !/^#/.test(key)) continue; // colours only for this check
    if (!byValue.has(key)) byValue.set(key, new Map());
    const m = byValue.get(key);
    if (!m.has(d.name)) m.set(d.name, new Set());
    m.get(d.name).add(familyOf(d.name) || '(no-family)');
  }
  const dupes = [];
  for (const [value, names] of byValue) {
    if (names.size < 2) continue;
    const fams = new Set();
    names.forEach(f => fams.add(f));
    if (fams.size < 2) continue; // same family -> scale, not duplication

    const allNames = [...names.keys()];
    // The first declaration is only a suggestion. A canonical token becomes
    // authoritative only when the caller explicitly maps a secondary to it.
    let primary = allNames[0];
    let primaryConfirmed = false;
    for (const secondary of allNames) {
      const requested = canonicalMap[secondary];
      if (typeof requested === 'string' && requested !== secondary && allNames.includes(requested)) {
        primary = requested;
        primaryConfirmed = true;
        break;
      }
    }
    dupes.push({
      value,
      names: allNames,
      families: [...fams],
      primary,
      primaryConfirmed,
      secondaryNames: allNames.filter(n => n !== primary)
    });
  }
  if (dupes.length) {
    push({
      id: 'duplicate-value',
      severity: severityOf('duplicate-value'),
      title: `${dupes.length} color values are expressed by multiple token names`,
      detail: dupes.slice(0, 8).map(d => `${d.value} = ${d.names.join(' = ')}`).join('；'),
      evidence: dupes.slice(0, 8).flatMap(d => {
        const locByName = new Map();
        for (const n of d.names) {
          const loc = declMap.get(n);
          if (loc) locByName.set(n, loc);
        }
        const primaryLoc = locByName.get(d.primary) || {};
        // One evidence entry per secondary name so a confirmed canonical can
        // produce one patch per alias — never an implicit first-declaration pick.
        return d.secondaryNames.map(secondary => {
          const secLoc = locByName.get(secondary) || primaryLoc;
          return {
            value: d.value,
            names: d.names,
            primary: d.primary,
            primaryConfirmed: d.primaryConfirmed,
            secondary,
            primaryFile: primaryLoc.file,
            primaryLine: primaryLoc.line,
            secondaryFile: secLoc.file,
            secondaryLine: secLoc.line
          };
        });
      }),
      suggestion: 'Choose one canonical name per color, then alias the rest to it. The first declaration is only a suggestion until you confirm it.'
    });
  }

  /* -------------------------------------------------- literal clusters */
  const rootNames = new Set(
    (graph.declarations || []).filter(d => d.scope === 'root').map(d => d.name)
  );
  for (const c of clusterLiterals(graph.literals || [], rootNames)) {
    push({
      id: 'literal-cluster',
      severity: severityOf('literal-cluster'),
      title: `${c.count} uses of literal ${c.value}`,
      detail: `${c.count} occurrences across ${c.files.length} file(s) — a token candidate. Suggested name: ${c.suggestedName} (confidence: ${c.namingConfidence}).`,
      evidence: [{
        value: c.value,
        normalized: c.normalized,
        count: c.count,
        files: c.files,
        suggestedName: c.suggestedName,
        namingConfidence: c.namingConfidence,
        suggestionBasis: c.suggestionBasis
      }],
      suggestion: 'Run `polish seed` to generate a draft tokens.css, edit the names in tokens.seed.json, then run `polish confirm` to replace the literals with var() references.'
    });
  }

  /* -------------------------------------------------------- hardcoded */
  if (observation && observation.documents) {
    // Compare within one theme: a value that differs between light and dark is
    // expected, a value that differs between two documents of the SAME theme is not.
    const declared = new Set((graph.declarations || []).map(d => d.name));
    const byTheme = new Map();
    for (const doc of observation.documents) {
      const theme = doc.theme || 'default';
      if (!byTheme.has(theme)) byTheme.set(theme, new Map());
      const m = byTheme.get(theme);
      for (const [name, value] of Object.entries(doc.variables || {})) {
        if (declared.has(name)) continue;
        const key = normalizeLiteral(value);
        if (!key || !/^#/.test(key)) continue;
        if (!m.has(key)) m.set(key, new Set());
        m.get(key).add(doc.label);
      }
    }
    const hardcoded = [];
    for (const [theme, m] of byTheme) {
      for (const [value, docs] of m) {
        if (docs.size >= 2) hardcoded.push({ value, theme, documents: [...docs] });
      }
    }
    if (hardcoded.length) {
      push({
        id: 'hardcoded',
        severity: severityOf('hardcoded'),
        title: `${hardcoded.length} colors are hardcoded across documents in the same theme with no matching token`,
        detail: hardcoded.slice(0, 10).map(d => `${d.value} (${d.theme}) appears in ${d.documents.slice(0, 3).join(', ')}`).join('; '),
        evidence: hardcoded.slice(0, 10).map(d => ({ value: d.value, theme: d.theme, documents: d.documents.slice(0, 5) })),
        suggestion: 'These are candidates for the token system: name the brand and semantic colors first, then replace them one by one.'
      });
    }
  }

  /* ---------------------------------------------------- runtime drift */
  if (observation && observation.documents) {
    // Per theme: a token must resolve to the same value in every document.
    const themes = new Map();
    for (const doc of observation.documents) {
      const theme = doc.theme || 'default';
      if (!themes.has(theme)) themes.set(theme, new Map());
      const m = themes.get(theme);
      for (const [name, value] of Object.entries(doc.variables || {})) {
        if (!m.has(name)) m.set(name, new Map());
        const perName = m.get(name);
        const key = normalizeLiteral(value);
        if (!perName.has(key)) perName.set(key, new Set());
        perName.get(key).add(doc.label);
      }
    }
    const drifting = [];
    for (const [theme, m] of themes) {
      for (const [name, values] of m) {
        if (values.size <= 1) continue;
        const where = new Set();
        values.forEach(docs => docs.forEach(d => where.add(d)));
        drifting.push({ name, theme, values: [...values.keys()], where: [...where] });
      }
    }
    if (drifting.length) {
      push({
        id: 'runtime-drift',
        severity: severityOf('runtime-drift'),
        title: `${drifting.length} tokens resolve to different values across documents in the same theme`,
        detail: drifting.slice(0, 10).map(d => `${d.name} [${d.theme}]: ${d.values.join(' / ')} (${d.where.length} documents)`).join('; '),
        evidence: drifting.slice(0, 12).map(d => ({ name: d.name, theme: d.theme, values: d.values, documents: d.where.slice(0, 6) })),
        suggestion: 'Runtime drift is a user-visible bug: the same token renders as different colors on different pages. Locate the source per document — usually each embedded app defines its own :root.'
      });
    }
  }

  const order = { error: 0, warn: 1, info: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity] || a.id.localeCompare(b.id));

  const bySeverity = findings.reduce((acc, f) => { acc[f.severity] = (acc[f.severity] || 0) + 1; return acc; }, {});

  return {
    version: 1,
    target: { kind: graph.target ? 'path' : 'unknown', value: graph.target },
    summary: {
      declarations: (graph.declarations || []).length,
      uniqueTokens: graph.summary ? graph.summary.uniqueTokens : 0,
      runtimeVariables: observation ? observation.documents.reduce((a, d) => a + Object.keys(d.variables || {}).length, 0) : 0,
      runtimeDocuments: observation ? observation.documents.length : 0,
      findings: findings.length,
      bySeverity,
      notes: (graph.declarations || []).length === 0
        ? ['No design tokens found — polish audits token relationships and cannot detect hardcoded values without tokens. Declare a few in a `:root` block, or run `polish seed` to generate a starter `tokens.css`, then re-run.']
        : []
    },
    findings
  };
}

export { cross, familyOf, isStateVariant, selectorClasses, clusterLiterals };
