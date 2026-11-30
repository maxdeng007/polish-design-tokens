/**
 * demo.js — generate a reproducible sample AI-generated project.
 *
 * The content here is the canonical fixture for the productization
 * acceptance chain (demo → seed → confirm → re-audit). P1's `polish init`
 * reuses the same content as its fixed input — this stays the single source,
 * never a second independently maintained sample.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

import { scan } from './scan.js';
import { clusterLiterals } from './cross.js';

const FILES = {
  'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Nova — Landing</title>
  <style>
    body {
      margin: 0;
      background-color: #ffffff;
      color: #0f1011;
      font-size: 14px;
    }
    .hero {
      padding: 24px 16px;
      background-color: #3b82f6;
      border-radius: 8px;
      color: #ffffff;
    }
    .hero h1 { font-size: 24px; }
    .card {
      padding: 16px;
      border-color: #e5e7eb;
      border-radius: 8px;
      color: #0f1011;
    }
    .btn {
      padding: 8px 16px;
      background-color: #3b82f6;
      color: #ffffff;
      border-radius: 8px;
    }
  </style>
</head>
<body>
  <div class="hero" style="padding: 24px 16px; background-color: #3b82f6; color: #ffffff; border-radius: 8px;">
    <h1>Nova</h1>
    <button class="btn" style="padding: 8px 16px; background-color: #3b82f6; color: #ffffff; border-radius: 8px;">Get started</button>
  </div>
  <div class="card" style="padding: 16px; border-color: #e5e7eb; border-radius: 8px; color: #0f1011;">
    An AI-generated landing page, straight out of the generator.
  </div>
</body>
</html>
`,
  'styles.css': `.nav {
  padding: 8px 16px;
  background-color: #ffffff;
  color: #0f1011;
}
.nav a { color: #3b82f6; }
.footer {
  padding: 16px;
  border-color: #e5e7eb;
  color: #0f1011;
  font-size: 14px;
}
.footer a {
  color: #3b82f6;
  border-radius: 8px;
}
`,
  'components/Card.jsx': `export default function Card({ title, body }) {
  return (
    <div style={{
      padding: '16px',
      backgroundColor: '#ffffff',
      borderColor: '#e5e7eb',
      borderRadius: '8px',
      color: '#0f1011',
    }}>
      <h3 style={{ color: '#3b82f6', fontSize: '14px' }}>{title}</h3>
      <p style={{ padding: '8px 16px', color: '#0f1011' }}>{body}</p>
    </div>
  );
}
`,
};

/**
 * Write the sample AI-generated project into a directory.
 * @param {object} [opts] { target?: string } — destination directory;
 *   defaults to a fresh temp dir.
 * @returns {{target: string, files: string[], clusterCount: number}}
 */
export function createDemo(opts = {}) {
  const target = path.resolve(
    opts.target || fs.mkdtempSync(path.join(os.tmpdir(), 'polish-demo-'))
  );
  for (const [rel, content] of Object.entries(FILES)) {
    const file = path.join(target, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, 'utf8');
  }
  const clusters = clusterLiterals(scan(target).literals || []);
  return { target, files: Object.keys(FILES), clusterCount: clusters.length };
}
