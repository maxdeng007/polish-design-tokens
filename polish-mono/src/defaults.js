/**
 * defaults.js — the polish-default token system (P2 design spec §2).
 *
 * The default system is a naming vocabulary plus numeric scales: roles and
 * component words constrain what a semantic name may look like, and the
 * px scales let numeric literals map onto step names deterministically.
 * Colour *values* are deliberately not defined — they are brand decisions
 * the human makes; only the semantic names are shipped.
 */

/** Fixed semantic roles. The vocabulary is closed on purpose (spec §2.1). */
export const ROLES = ['surface', 'text', 'border'];

/** Component words usable as the variant part of a colour name (spec §2.2). */
export const COMPONENT_WORDS = [
  'hero', 'card', 'btn', 'button', 'header', 'nav', 'body', 'main',
  'footer', 'section', 'panel', 'container', 'badge', 'input', 'modal',
  'sidebar', 'toolbar', 'list', 'item', 'table', 'form', 'title', 'label',
  'caption'
];

/** Property → semantic role for colour-kind literals (spec §2.3). */
export const PROPERTY_ROLE = {
  color: 'text',
  background: 'surface',
  'background-color': 'surface',
  'border-color': 'border'
};

/** Numeric step scales in px, 1-based step names (spec §2.4). */
export const SCALES = {
  space: [4, 8, 12, 16, 20, 24, 32, 40, 48, 64],
  radius: [0, 2, 4, 8, 12, 16, 24],
  'font-size': [12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64]
};

/** The whole default system, for API consumers and tests. */
export const DEFAULT_SYSTEM = {
  roles: ROLES,
  componentWords: COMPONENT_WORDS,
  propertyRole: PROPERTY_ROLE,
  scales: SCALES
};

/** Role a colour property implies, or null when the property is not colour. */
export function roleOfProperty(property) {
  return PROPERTY_ROLE[String(property || '').toLowerCase()] || null;
}

/** Is this word a known component variant? */
export function isComponentWord(word) {
  return COMPONENT_WORDS.includes(String(word || '').toLowerCase());
}

/** Is this word a known semantic role? */
export function isRoleWord(word) {
  return ROLES.includes(String(word || '').toLowerCase());
}

/**
 * Map a px value onto its nearest scale step (spec §2.4). Returns the
 * 1-based step index, or null when the value is not a px dimension or the
 * kind has no scale. Ties resolve to the smaller step so the mapping is
 * deterministic.
 */
export function scaleStepOf(kind, value) {
  const scale = SCALES[kind];
  if (!scale) return null;
  const m = /^(-?[\d.]+)px$/i.exec(String(value || '').trim());
  if (!m) return null;
  const n = parseFloat(m[1]);
  if (!Number.isFinite(n) || n < 0) return null;
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < scale.length; i++) {
    const dist = Math.abs(scale[i] - n);
    if (dist < bestDist) { bestDist = dist; bestIdx = i; }
  }
  return bestIdx + 1;
}

/** Render the polish-default tokens.css draft (spec §2.5). */
export function renderDefaultCss() {
  const lines = [':root {', '  /* ---- polish-default: numeric scales ---- */'];
  for (const [kind, steps] of Object.entries(SCALES)) {
    for (let i = 0; i < steps.length; i++) {
      lines.push(`  --${kind}-${i + 1}: ${steps[i]}px;`);
    }
  }
  lines.push('  /* ---- polish-default: colour semantic layer (names only) ---- */');
  lines.push('  /* Declare one value per role; edit freely. Variant forms:');
  lines.push('     --color-{role}            e.g. --color-surface, --color-text, --color-border');
  lines.push('     --color-{role}-{variant}  e.g. --color-surface-card, --color-text-header */');
  lines.push('}');
  return lines.join('\n') + '\n';
}
