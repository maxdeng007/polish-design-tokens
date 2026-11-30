import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_SYSTEM,
  ROLES,
  COMPONENT_WORDS,
  PROPERTY_ROLE,
  SCALES,
  roleOfProperty,
  isComponentWord,
  isRoleWord,
  scaleStepOf,
  renderDefaultCss,
} from '../src/defaults.js';

test('default system data is well-formed', () => {
  assert.deepEqual(ROLES, ['surface', 'text', 'border']);
  assert.ok(COMPONENT_WORDS.length >= 20);
  assert.ok(new Set(COMPONENT_WORDS).size === COMPONENT_WORDS.length);
  assert.deepEqual(Object.keys(PROPERTY_ROLE).sort(), ['background', 'background-color', 'border-color', 'color']);
  assert.deepEqual(Object.keys(SCALES).sort(), ['font-size', 'radius', 'space']);
  assert.deepEqual(DEFAULT_SYSTEM.roles, ROLES);
  assert.deepEqual(DEFAULT_SYSTEM.componentWords, COMPONENT_WORDS);
  assert.deepEqual(DEFAULT_SYSTEM.propertyRole, PROPERTY_ROLE);
  assert.deepEqual(DEFAULT_SYSTEM.scales, SCALES);
});

test('scales are ascending numeric arrays', () => {
  for (const [kind, scale] of Object.entries(SCALES)) {
    assert.ok(scale.length >= 5, `${kind} has a usable scale`);
    for (let i = 1; i < scale.length; i++) assert.ok(scale[i] > scale[i - 1], `${kind} ascending`);
  }
});

test('roleOfProperty maps colour properties and rejects others', () => {
  assert.equal(roleOfProperty('color'), 'text');
  assert.equal(roleOfProperty('background'), 'surface');
  assert.equal(roleOfProperty('background-color'), 'surface');
  assert.equal(roleOfProperty('border-color'), 'border');
  assert.equal(roleOfProperty('Color'), 'text');
  assert.equal(roleOfProperty('padding'), null);
  assert.equal(roleOfProperty(''), null);
  assert.equal(roleOfProperty(null), null);
});

test('word-list membership is case-insensitive and rejects junk', () => {
  assert.ok(isComponentWord('Card'));
  assert.ok(isComponentWord('btn'));
  assert.ok(!isComponentWord('widget'));
  assert.ok(!isComponentWord(''));
  assert.ok(isRoleWord('surface'));
  assert.ok(isRoleWord('Border'));
  assert.ok(!isRoleWord('card'));
});

test('scaleStepOf maps px values onto nearest step, 1-based', () => {
  assert.equal(scaleStepOf('space', '4px'), 1);
  assert.equal(scaleStepOf('space', '8px'), 2);
  assert.equal(scaleStepOf('space', '16px'), 4);
  assert.equal(scaleStepOf('space', '64px'), 10);
  assert.equal(scaleStepOf('radius', '8px'), 4);
  assert.equal(scaleStepOf('font-size', '14px'), 2);
  assert.equal(scaleStepOf('font-size', '24px'), 6);
});

test('scaleStepOf rejects off-scale and non-px inputs', () => {
  assert.equal(scaleStepOf('space', '0.5rem'), null);
  assert.equal(scaleStepOf('space', ''), null);
  assert.equal(scaleStepOf('space', null), null);
  assert.equal(scaleStepOf('space', '8'), null);
  assert.equal(scaleStepOf('color', '8px'), null);
  assert.equal(scaleStepOf('unknown-kind', '8px'), null);
});

test('renderDefaultCss emits :root declarations with scale steps', () => {
  const css = renderDefaultCss();
  assert.match(css, /:root\s*\{/);
  assert.match(css, /--space-2:\s*8px;/);
  assert.match(css, /--space-4:\s*16px;/);
  assert.match(css, /--radius-4:\s*8px;/);
  assert.match(css, /--font-size-2:\s*14px;/);
});
