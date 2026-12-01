#!/usr/bin/env node
/**
 * validate-manifests.mjs — validate the MCP distribution manifests (B2).
 *
 * 1. polish-mono/server.json → official MCP server schema, fetched fresh from
 *    the pinned schema URL (sha256 reported as evidence).
 * 2. smithery.yaml → Smithery config shape. Smithery publishes no JSON schema
 *    for smithery.yaml (no .schema.json on smithery.ai), so this validates the
 *    documented config structure: startCommand.type / commandFunction /
 *    configSchema.
 *
 * Exit 0 when both manifests pass, 1 otherwise. Repeatable locally and in CI.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(repoRoot, 'polish-mono', 'package.json'));
const AjvMod = require('ajv');
const Ajv = AjvMod.default || AjvMod;
const formatsMod = require('ajv-formats');
const addFormats = formatsMod.default || formatsMod;
const yaml = require('js-yaml');

const SCHEMA_URL = 'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json';

const failures = [];

const schemaRes = await fetch(SCHEMA_URL, { signal: AbortSignal.timeout(30000) });
if (!schemaRes.ok) {
  console.error(`FAIL: could not fetch the official server schema: HTTP ${schemaRes.status} (${SCHEMA_URL})`);
  process.exit(1);
}
const schemaText = await schemaRes.text();
const schemaSha = createHash('sha256').update(schemaText).digest('hex');
const schema = JSON.parse(schemaText);

const serverManifest = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'polish-mono', 'server.json'), 'utf8')
);
const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const serverValid = ajv.validate(schema, serverManifest);
if (serverValid) {
  console.log('PASS: server.json conforms to the official MCP server schema');
  console.log(`      schema ${SCHEMA_URL}`);
  console.log(`      schema sha256 ${schemaSha}`);
} else {
  failures.push('server.json');
  console.error('FAIL: server.json does not conform to the official MCP server schema:');
  for (const err of ajv.errors || []) {
    console.error(`      - ${err.instancePath || '/'}: ${err.message}${err.params ? ` (${JSON.stringify(err.params)})` : ''}`);
  }
}

const smitheryDoc = yaml.load(
  fs.readFileSync(path.join(repoRoot, 'smithery.yaml'), 'utf8')
);
const smitheryChecks = [
  ['top level is a mapping', smitheryDoc && typeof smitheryDoc === 'object' && !Array.isArray(smitheryDoc)],
  ['startCommand is a mapping', smitheryDoc?.startCommand && typeof smitheryDoc.startCommand === 'object' && !Array.isArray(smitheryDoc.startCommand)],
  ['startCommand.type is "stdio"', smitheryDoc?.startCommand?.type === 'stdio'],
  ['startCommand.commandFunction is a non-empty string', typeof smitheryDoc?.startCommand?.commandFunction === 'string' && smitheryDoc.startCommand.commandFunction.trim().length > 0],
  ['startCommand.configSchema is a mapping', smitheryDoc?.startCommand?.configSchema && typeof smitheryDoc.startCommand.configSchema === 'object' && !Array.isArray(smitheryDoc.startCommand.configSchema)],
];
const smitheryOk = smitheryChecks.every(([, ok]) => ok);
if (smitheryOk) {
  console.log('PASS: smithery.yaml conforms to the Smithery config shape (startCommand.type=stdio, commandFunction, configSchema)');
} else {
  failures.push('smithery.yaml');
  console.error('FAIL: smithery.yaml does not conform to the Smithery config shape:');
  for (const [name, ok] of smitheryChecks) {
    if (!ok) console.error(`      - ${name}`);
  }
}

if (failures.length > 0) {
  console.error(`\n${failures.length} manifest(s) failed validation`);
  process.exit(1);
}
console.log('\nAll distribution manifests validated OK');
