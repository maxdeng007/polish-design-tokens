import { test } from 'node:test';
import assert from 'node:assert/strict';

import { suggestName } from '../src/naming.js';
import { clusterLiterals } from '../src/cross.js';

/** Build a minimal cluster for suggestName (it only reads these fields). */
function cluster(kind, value, occurrences) {
  return { value, normalized: value, kind, occurrences };
}

function occ(property, selector, value) {
  return { property, selector, value };
}

test('high: colour with property + component selector gets a variant name', () => {
  const r = suggestName(cluster('color', '#fff', [
    occ('background', '.card', '#fff'),
    occ('background', '.card', '#fff')
  ]));
  assert.equal(r.name, '--color-surface-card');
  assert.equal(r.confidence, 'high');
  assert.match(r.basis, /property=background→surface/);
  assert.match(r.basis, /selector=\.card→card/);
});

test('high: border property with a component selector', () => {
  const r = suggestName(cluster('color', '#e5e7eb', [
    occ('border-color', '.btn', '#e5e7eb')
  ]));
  assert.equal(r.name, '--color-border-btn');
  assert.equal(r.confidence, 'high');
});

test('high: numeric value with a component selector maps onto the scale', () => {
  const r = suggestName(cluster('space', '8px', [
    occ('padding', '.card', '8px')
  ]));
  assert.equal(r.name, '--space-2');
  assert.equal(r.confidence, 'high');
});

test('medium: colour property without a component selector gets a role-only name', () => {
  const r = suggestName(cluster('color', '#fff', [
    occ('color', 'a', '#fff'),
    occ('color', 'b', '#fff')
  ]));
  assert.equal(r.name, '--color-text');
  assert.equal(r.confidence, 'medium');
});

test('medium: numeric value without a component selector maps onto the scale', () => {
  const r = suggestName(cluster('space', '16px', [
    occ('padding', null, '16px')
  ]));
  assert.equal(r.name, '--space-4');
  assert.equal(r.confidence, 'medium');
});

test('medium: several components with one role drop the variant', () => {
  const r = suggestName(cluster('color', '#fff', [
    occ('color', '.card', '#fff'),
    occ('color', '.btn', '#fff')
  ]));
  assert.equal(r.name, '--color-text');
  assert.equal(r.confidence, 'medium');
  assert.match(r.basis, /multiple components/);
});

test('low: conflicting roles fall back to the ordinal (name null)', () => {
  const r = suggestName(cluster('color', '#fff', [
    occ('color', null, '#fff'),
    occ('background', null, '#fff')
  ]));
  assert.equal(r.name, null);
  assert.equal(r.confidence, 'low');
  assert.match(r.basis, /conflicting roles: text, surface|conflicting roles/);
});

test('low: a semantic name already declared in the project demotes', () => {
  const r = suggestName(cluster('color', '#fff', [
    occ('color', 'a', '#fff')
  ]), { existingNames: new Set(['--color-text']) });
  assert.equal(r.name, null);
  assert.equal(r.confidence, 'low');
  assert.match(r.basis, /already declared/);
});

test('low: non-px numeric values do not map onto the scale', () => {
  const r = suggestName(cluster('space', '0.5rem', [
    occ('padding', '.card', '0.5rem')
  ]));
  assert.equal(r.name, null);
  assert.equal(r.confidence, 'low');
});

test('low: no signal at all falls back to the ordinal', () => {
  const r = suggestName(cluster('color', '#fff', []));
  assert.equal(r.name, null);
  assert.equal(r.confidence, 'low');
});

test('scale ties resolve to the smaller step (deterministic)', () => {
  const r = suggestName(cluster('space', '10px', [
    occ('padding', null, '10px')
  ]));
  assert.equal(r.name, '--space-2'); // nearest of 8 / 12 → 8
});

test('word outside the component vocabulary does not become a variant', () => {
  const r = suggestName(cluster('color', '#fff', [
    occ('background', '.widget', '#fff')
  ]));
  assert.equal(r.name, '--color-surface');
  assert.equal(r.confidence, 'medium');
});

test('clusterLiterals: a scale-step collision demotes the later cluster', () => {
  // 9px and 10px both map onto step 2 (--space-2). One cluster keeps the
  // semantic name; the other demotes — and its ordinal must skip the
  // taken name so tokens.css never gets two --space-2 declarations.
  const clusters = clusterLiterals([
    { value: '9px', normalized: '9px', kind: 'space', property: 'padding', selector: null, file: 'a.css', line: 1 },
    { value: '9px', normalized: '9px', kind: 'space', property: 'padding', selector: null, file: 'b.css', line: 1 },
    { value: '10px', normalized: '10px', kind: 'space', property: 'padding', selector: null, file: 'a.css', line: 2 },
    { value: '10px', normalized: '10px', kind: 'space', property: 'padding', selector: null, file: 'b.css', line: 2 }
  ]);
  assert.equal(clusters.length, 2);
  // Clusters sort by kind + normalized value, so '10px' is processed first.
  const byValue = new Map(clusters.map(c => [c.value, c]));
  assert.equal(byValue.get('10px').suggestedName, '--space-2');
  assert.equal(byValue.get('10px').namingConfidence, 'medium');
  assert.equal(byValue.get('9px').suggestedName, '--space-3');
  assert.equal(byValue.get('9px').namingConfidence, 'low');
});

test('clusterLiterals: an existing root token demotes the semantic name', () => {
  const clusters = clusterLiterals([
    { value: '#fff', normalized: '#ffffff', kind: 'color', property: 'color', selector: 'a', file: 'a.css', line: 1 },
    { value: '#fff', normalized: '#ffffff', kind: 'color', property: 'color', selector: 'b', file: 'b.css', line: 1 }
  ], new Set(['--color-text']));
  assert.equal(clusters[0].suggestedName, '--color-1');
  assert.equal(clusters[0].namingConfidence, 'low');
});
