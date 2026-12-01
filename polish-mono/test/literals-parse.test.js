import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSource, normalizeValue, normalizeLiteral } from '../src/parse.js';

test('parseCss: whitelisted property collects scalar literal', () => {
  const r = parseSource('a{color:#fff}', 'a.css');
  assert.equal(r.literals.length, 1);
  assert.deepEqual(r.literals[0], {
    value: '#fff', normalized: '#ffffff', kind: 'color',
    property: 'color', selector: 'a', file: 'a.css', line: 1
  });
});

test('parseCss: property outside whitelist is not collected', () => {
  const r = parseSource('a{margin:8px}', 'a.css');
  assert.equal(r.literals.length, 0);
});

test('parseCss: non-scalar component skips the whole value', () => {
  const r = parseSource('a{background:#fff url(x.png)}', 'a.css');
  assert.equal(r.literals.length, 0);
});

test('parseCss: scalar components on one line yield two occurrences', () => {
  const r = parseSource('a{padding:8px 16px}', 'a.css');
  assert.equal(r.literals.length, 2);
  assert.deepEqual(r.literals.map(l => l.value), ['8px', '16px']);
  assert.equal(r.literals[0].line, 1);
  assert.equal(r.literals[1].line, 1);
});

test('parseCss: var() values are skipped', () => {
  const r = parseSource('a{color:var(--x)}', 'a.css');
  assert.equal(r.literals.length, 0);
});

test('parseCss: basic named colors map to hex, unmapped ones stay as-is', () => {
  const r = parseSource('a{color:white} b{color:#fff} c{color:rebeccapurple}', 'a.css');
  assert.deepEqual(r.literals.map(l => l.normalized), ['#ffffff', '#ffffff', 'rebeccapurple']);
});

test('parseCss: spaced functional color is collected as one component', () => {
  const r = parseSource('a{color:rgba(0 0 0 .5)} b{background:rgb(255 255 255)}', 'a.css');
  assert.equal(r.literals.length, 2);
  assert.deepEqual(r.literals.map(l => l.value), ['rgba(0 0 0 .5)', 'rgb(255 255 255)']);
  assert.deepEqual(r.literals.map(l => l.normalized), ['#000000/.5', '#ffffff']);
});

test('parseCss: comma functional color is collected like its spaced form', () => {
  const r = parseSource('a{color:rgba(0, 0, 0, .5)} b{color:rgba(0 0 0 .5)}', 'a.css');
  assert.equal(r.literals.length, 2);
  assert.deepEqual(r.literals.map(l => l.normalized), ['#000000/.5', '#000000/.5']);
});

test('parseCss: spaced functional color does not break the conservative skip', () => {
  const r = parseSource('a{color:rgba(0 0 0 .5) url(x.png)}', 'a.css');
  assert.equal(r.literals.length, 0);
});

test('normalizeValue: spaced and comma functional colors normalize identically', () => {
  assert.equal(normalizeValue('rgba(0 0 0 .5)'), normalizeValue('rgba(0, 0, 0, .5)'));
  assert.equal(normalizeValue('rgb(255 255 255)'), normalizeValue('rgb(255,255,255)'));
});

test('parseCss: quoted values are not literals', () => {
  const r = parseSource('a{color:"#fff"}', 'a.css');
  assert.equal(r.literals.length, 0);
});

test('parseCss: comments never produce literals', () => {
  const r = parseSource('a{/* padding: 8px */}', 'a.css');
  assert.equal(r.literals.length, 0);
});

test('parseCss: line numbers follow the declaration', () => {
  const r = parseSource('a{\nb{color:#fff}\n}', 'a.css');
  assert.equal(r.literals[0].line, 2);
});

test('parseCss: multiple declarations on one physical line keep that line', () => {
  const r = parseSource('a{color:#fff;background:#fff;border-radius:8px}', 'a.css');
  assert.equal(r.literals.length, 3);
  for (const l of r.literals) {
    assert.equal(l.line, 1, `declaration on the same line must report line 1, got ${l.line}`);
  }
  const r2 = parseSource('a{color:#fff}\nb{background:#fff}\n', 'a.css');
  assert.equal(r2.literals[0].line, 1);
  assert.equal(r2.literals[1].line, 2);
});

test('parseHtml: inline style attribute is collected', () => {
  const r = parseSource('<div style="padding:8px 16px">x</div>', 'a.html');
  assert.equal(r.literals.length, 2);
  assert.equal(r.literals[0].file, 'a.html');
});

test('parseHtml: <style> block is collected', () => {
  const r = parseSource('<style>\na{color:#fff}\n</style>', 'a.html');
  assert.equal(r.literals.length, 1);
  assert.equal(r.literals[0].line, 2);
});

test('parseJs: JSX style object is collected', () => {
  const src = 'const A = () => <div style={{ background: "#fff", padding: "8px" }} />;';
  const r = parseSource(src, 'a.jsx');
  assert.equal(r.literals.length, 2);
  assert.deepEqual(r.literals.map(l => l.value), ['#fff', '8px']);
  assert.equal(r.literals[0].line, 1);
});

test('parseJs: setProperty with whitelisted property is collected', () => {
  const r = parseSource("el.setProperty('color', '#fff');", 'a.js');
  assert.equal(r.literals.length, 1);
  assert.equal(r.literals[0].value, '#fff');
  assert.equal(r.literals[0].property, 'color');
});

test('parseJs: non-CSS-context string is not collected', () => {
  const r = parseSource('const doc = "color: #fff";', 'a.js');
  assert.equal(r.literals.length, 0);
});

test('parseJs: JSX camelCase style props are collected with kebab property and correct kind', () => {
  const src = 'const C = () => <div style={{ backgroundColor: "#fff", borderColor: "#e5e7eb", borderRadius: "8px", fontSize: "14px" }} />;';
  const r = parseSource(src, 'a.jsx');
  assert.equal(r.literals.length, 4);
  const byProp = Object.fromEntries(r.literals.map(l => [l.property, l]));
  assert.equal(byProp['background-color'].kind, 'color');
  assert.equal(byProp['background-color'].value, '#fff');
  assert.equal(byProp['border-color'].kind, 'color');
  assert.equal(byProp['border-radius'].kind, 'radius');
  assert.equal(byProp['border-radius'].value, '8px');
  assert.equal(byProp['font-size'].kind, 'font-size');
  assert.equal(byProp['font-size'].value, '14px');
});

test('parseJs: setProperty with camelCase property is collected', () => {
  const r = parseSource("el.setProperty('backgroundColor', '#fff');", 'a.js');
  assert.equal(r.literals.length, 1);
  assert.equal(r.literals[0].value, '#fff');
  assert.equal(r.literals[0].property, 'background-color');
  assert.equal(r.literals[0].kind, 'color');
});

test('parseJs: camelCase keys outside the literal whitelist are not collected', () => {
  const r = parseSource('const A = () => <div style={{ fontWeight: "700", marginLeft: "8px" }} />;', 'a.jsx');
  assert.equal(r.literals.length, 0);
});


test('normalizeLiteral: basic named colors map to their hex equivalent', () => {
  assert.equal(normalizeLiteral('white'), '#ffffff');
  assert.equal(normalizeLiteral('WHITE'), '#ffffff');
  assert.equal(normalizeLiteral('  black '), '#000000');
  assert.equal(normalizeLiteral('red'), '#ff0000');
});

test('normalizeLiteral: non-named values fall through to normalizeValue', () => {
  assert.equal(normalizeLiteral('#fff'), normalizeValue('#fff'));
  assert.equal(normalizeLiteral('rgb(255 255 255)'), normalizeValue('rgb(255 255 255)'));
  assert.equal(normalizeLiteral('8px'), '8px');
});

test('normalizeLiteral: unmapped named colors keep the global behavior', () => {
  assert.equal(normalizeLiteral('rebeccapurple'), 'rebeccapurple');
});

test('normalizeLiteral: undefined and empty input are safe', () => {
  assert.equal(normalizeLiteral(''), normalizeValue(''));
  assert.equal(normalizeLiteral(undefined), normalizeValue(undefined));
});

test('normalizeLiteral: global normalizeValue keeps its old semantics for named colors', () => {
  assert.equal(normalizeValue('white'), 'white');
});
