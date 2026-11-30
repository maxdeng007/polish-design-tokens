/**
 * naming.js — semantic name derivation for literal clusters (P2 design
 * spec §3).
 *
 * Input: a literal cluster (occurrences aggregated by normalized value)
 * plus the set of token names already declared in the project. Output:
 * { name, confidence, basis } where confidence is one of
 * 'high' | 'medium' | 'low'.
 *
 * The gate is deliberately conservative (宁缺毋滥): a wrong semantic name
 * is worse than --color-1, because people trust the name. high requires
 * both a property signal and a selector signal; a single signal yields a
 * semantic name flagged provisional; no signal (or a triggered guard)
 * falls back to the ordinal --{kind}-{ordinal}, which clusterLiterals
 * fills in — for 'low' this function returns name: null.
 */

import { roleOfProperty, isComponentWord, scaleStepOf, COMPONENT_WORDS } from './defaults.js';

/** Component word in a selector, or null. First class word wins. */
function componentOf(selector) {
  if (!selector) return null;
  const first = String(selector).split(',')[0].trim();
  const words = (first.match(/\.[A-Za-z0-9_-]+/g) || []).map(c => c.slice(1).toLowerCase());
  for (const w of words) {
    if (isComponentWord(w)) return w;
  }
  return null;
}

/**
 * Suggest a name for one literal cluster.
 * @param {object} cluster — { value, normalized, kind, occurrences, … }
 * @param {object} [opts] — { existingNames?: Set<string> } names already
 *   declared as root tokens; a semantic name that clashes demotes to low.
 * @returns {{ name: string|null, confidence: 'high'|'medium'|'low', basis: string }}
 */
export function suggestName(cluster, opts = {}) {
  const occ = cluster.occurrences || [];
  const existing = opts.existingNames instanceof Set ? opts.existingNames : new Set();

  if (cluster.kind === 'color') {
    const roles = new Set();
    const roleProps = new Map();   // role → first property seen
    const variants = new Set();
    let selectorWithRole = null;   // first selector seen for the (sole) role
    for (const o of occ) {
      const role = roleOfProperty(o.property);
      if (!role) continue;
      roles.add(role);
      if (!roleProps.has(role)) roleProps.set(role, o.property);
      const c = componentOf(o.selector);
      if (c) variants.add(c);
      if (!selectorWithRole && c) selectorWithRole = { prop: o.property, role, variant: c, selector: o.selector };
    }

    if (roles.size === 1) {
      const role = [...roles][0];
      const base = `--color-${role}`;
      if (variants.size === 1) {
        const name = `${base}-${[...variants][0]}`;
        if (validateHigh(name, cluster.kind)) {
          if (existing.has(name)) {
            return low('name already declared in the project');
          }
          return {
            name, confidence: 'high',
            basis: `property=${roleProps.get(role)}→${role}; selector=${selectorWithRole ? selectorWithRole.selector : '?'}→${[...variants][0]}`
          };
        }
      }
      // Role consistent, but no variant or several variants: role-only name.
      if (validateMedium(base, cluster.kind)) {
        if (existing.has(base)) {
          return low('name already declared in the project');
        }
        return {
          name: base, confidence: 'medium',
          basis: `property=${roleProps.get(role)}→${role}` +
            (variants.size > 1 ? `; multiple components (${[...variants].join(', ')}) — role kept, variant dropped` : ' (no component selector)')
        };
      }
    }
    if (roles.size > 1) {
      return low(`conflicting roles: ${[...roles].join(', ')}`);
    }
    return low('no property/selector signal');
  }

  // Numeric kinds: the value maps onto a default scale step.
  const step = scaleStepOf(cluster.kind, cluster.value);
  if (step === null) {
    return low('value does not map onto the default scale');
  }
  const name = `--${cluster.kind}-${step}`;
  const components = new Set();
  for (const o of occ) {
    const c = componentOf(o.selector);
    if (c) components.add(c);
  }
  if (components.size > 0 && validateHigh(name, cluster.kind) && !existing.has(name)) {
    return {
      name, confidence: 'high',
      basis: `value=${cluster.value}→${cluster.kind} step ${step}; selector=.${[...components][0]}`
    };
  }
  if (validateMedium(name, cluster.kind) && !existing.has(name)) {
    return {
      name, confidence: 'medium',
      basis: `value=${cluster.value}→${cluster.kind} step ${step}` +
        (components.size > 0 ? '; selector signal not on the value' : ' (no component selector)')
    };
  }
  return low(existing.has(name) ? 'name already declared in the project' : 'name shape invalid');
}

/** high names must match the closed vocabulary exactly (spec §3.4.1). */
function validateHigh(name, kind) {
  if (kind === 'color') return /^--color-(surface|text|border)-[a-z]+$/.test(name)
    && COMPONENT_WORDS.includes(name.split('-').pop());
  return /^--(space|radius|font-size)-\d+$/.test(name);
}

/** medium names are role-only or scale-step shapes. */
function validateMedium(name, kind) {
  if (kind === 'color') return /^--color-(surface|text|border)$/.test(name);
  return /^--(space|radius|font-size)-\d+$/.test(name);
}

function low(reason) {
  return { name: null, confidence: 'low', basis: `ordinal fallback: ${reason}` };
}
