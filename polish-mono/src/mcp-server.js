#!/usr/bin/env node
/**
 * polish MCP Server
 * Exposes design token polish capabilities as MCP tools.
 * Full pipeline: extract → audit → plan → diff → apply.
 */

import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readFileSync } from 'fs';

import { polish_extract } from './handlers/polish-extract.js';
import { polish_audit } from './handlers/polish-audit.js';
import { polish_plan } from './handlers/polish-plan.js';
import { polish_diff } from './handlers/polish-diff.js';
import { polish_apply } from './handlers/polish-apply.js';
import { polish_rollback } from './handlers/polish-rollback.js';
import { polish_doctor } from './handlers/polish-doctor.js';
import { polish_style_lookup } from './handlers/polish-style-lookup.js';
import { polish_seed } from './handlers/polish-seed.js';
import { polish_vocab } from './handlers/polish-vocab.js';
import { polish_preflight } from './handlers/polish-preflight.js';
import { instructions } from './instructions.js';
import { measure } from './measure.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));
const VERSION = pkg.version || '0.0.0';

const tools = {};

tools['polish_extract'] = async (args) => { return await polish_extract(args, {}); };
tools['polish_audit'] = async (args) => { return await polish_audit(args, {}); };
tools['polish_plan'] = async (args) => { return await polish_plan(args, {}); };
tools['polish_diff'] = async (args) => { return await polish_diff(args, {}); };
tools['polish_apply'] = async (args) => { return await polish_apply(args, {}); };
tools['polish_rollback'] = async (args) => { return await polish_rollback(args, {}); };
tools['polish_doctor'] = async (args) => { return await polish_doctor(args, {}); };
tools['polish_style_lookup'] = async (args) => { return await polish_style_lookup(args, {}); };
tools['polish_seed'] = async (args) => { return await polish_seed(args, {}); };
tools['polish_vocab'] = async (args) => { return await polish_vocab(args, {}); };
tools['polish_preflight'] = async (args) => { return await polish_preflight(args, {}); };
tools['polish_measure'] = async (args) => {
  const docs = args.documents || [];
  return measure(docs);
};

const toolDefinitions = [
  {
    name: 'polish_extract',
    description: 'Extract design tokens from a directory so AI-generated pages stay maintainable. Returns the token graph with declarations, conflicts, dangling refs, and orphans.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Directory path to scan for CSS/JS token declarations' },
        ignore: {
          type: 'array',
          items: { type: 'string' },
          description: 'Path fragments to skip during scan (e.g. ["node_modules", "dist"])'
        }
      },
      required: ['target']
    },
    outputSchema: {
      type: 'object',
      properties: {
        version: { type: 'string' },
        root: { type: 'string' },
        target: { type: 'string' },
        files: { type: 'array', items: { type: 'string' } },
        themes: { type: 'array', items: { type: 'string' } },
        declarations: { type: 'array' },
        references: { type: 'array' },
        conflicts: { type: 'array' },
        dangling: { type: 'array' },
        orphans: { type: 'array' },
        summary: { type: 'object' }
      },
      required: ['declarations', 'references', 'summary']
    }
  },
  {
    name: 'polish_audit',
    description: 'Critique a directory for token problems and hardcoded literals — the audit that keeps AI-generated pages maintainable. Returns { findings, summary, graphSummary, observation }. Pass observation data to enable runtime-drift and hardcoded detection. Pass canonical to confirm secondary→primary token decisions for duplicate-value auto-fixes.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Directory path to audit' },
        ignore: {
          type: 'array',
          items: { type: 'string' },
          description: 'Path fragments to skip during scan'
        },
        canonical: {
          type: 'object',
          description: 'Explicit secondary→primary token decisions for duplicate-value auto-fixes, e.g. {"--heading":"--text"}. Without this, the first declaration is only a suggestion and no automatic alias patch is produced.',
          additionalProperties: { type: 'string' }
        },
        observation: {
          type: 'object',
          description: 'Optional runtime observation for detecting runtime-drift and hardcoded values. Use polish_measure to build this.',
          properties: {
            documents: {
              type: 'array',
              description: 'Runtime-observed documents, each with label, theme, and variables',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string', description: 'Document identifier (page name or URL)' },
                  theme: { type: 'string', description: 'Theme name (e.g. "light", "dark")' },
                  variables: {
                    type: 'object',
                    description: 'Map of token name to resolved runtime value',
                    additionalProperties: { type: 'string' }
                  }
                }
              }
            }
          }
        }
      },
      required: ['target']
    },
    outputSchema: {
      type: 'object',
      properties: {
        findings: { type: 'array' },
        summary: { type: 'object' },
        graphSummary: { type: 'object' },
        observation: { type: ['object', 'null'] }
      },
      required: ['findings', 'summary', 'graphSummary', 'observation']
    }
  },
  {
    name: 'polish_measure',
    description: 'Normalize runtime observation data (from browser DevTools or similar) so polish_audit can detect drift and hardcoded values in AI-generated pages. Call before polish_audit with observation data.',
    inputSchema: {
      type: 'object',
      properties: {
        documents: {
          type: 'array',
          description: 'Raw runtime document observations. Each document should have a label, theme, and variables map.',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string', description: 'Document identifier (page name or URL)' },
              theme: { type: 'string', description: 'Theme name (e.g. "light", "dark")' },
              variables: {
                type: 'object',
                description: 'Map of token name to resolved runtime value',
                additionalProperties: { type: 'string' }
              }
            }
          }
        }
      },
      required: ['documents']
    },
    outputSchema: {
      type: 'object',
      properties: {
        documents: { type: 'array' }
      },
      required: ['documents']
    }
  },
  {
    name: 'polish_plan',
    description: 'Convert audit findings into an ordered, classified action list for maintainable AI-generated pages. Returns { plan, summary }. Mechanical items can be auto-fixed; judgmental items need agent judgement.',
    inputSchema: {
      type: 'object',
      properties: {
        findings: {
          type: 'array',
          description: 'Findings array from polish_audit output',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'Finding type (conflict, hardcoded, dangling, etc.)' },
              severity: { type: 'string', enum: ['error', 'warn', 'info'] },
              title: { type: 'string' },
              detail: { type: 'string' },
              evidence: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    file: { type: 'string' },
                    line: { type: 'number' },
                    scope: { type: 'string' },
                    selector: { type: 'string' },
                    value: { type: 'string' },
                    names: { type: 'array', items: { type: 'string' } },
                    primary: { type: 'string' },
                    secondary: { type: 'string' },
                    primaryConfirmed: { type: 'boolean' },
                    canonical: { type: 'boolean' }
                  }
                }
              },
              suggestion: { type: 'string' }
            },
            required: ['id']
          }
        }
      },
      required: ['findings']
    },
    outputSchema: {
      type: 'object',
      properties: {
        plan: { type: 'array' },
        summary: { type: 'object' }
      },
      required: ['plan', 'summary']
    }
  },
  {
    name: 'polish_diff',
    description: 'Generate mechanical patches (before/after) so AI-generated pages become maintainable. Returns { patches, preview }. Only processes mechanical items; judgmental items are skipped.',
    inputSchema: {
      type: 'object',
      properties: {
        plan: {
          type: 'array',
          description: 'Plan array from polish_plan',
          items: {
            type: 'object',
            properties: {
              finding: { type: 'object' },
              action: { type: 'string' },
              type: { type: 'string' },
              priority: { type: 'number' },
              mechanical: { type: 'boolean' },
              judgmental: { type: 'boolean' }
            },
            required: ['finding', 'mechanical']
          }
        },
        target: { type: 'string', description: 'Target directory to resolve relative file paths in patches' }
      },
      required: ['plan']
    },
    outputSchema: {
      type: 'object',
      properties: {
        patches: { type: 'array' },
        preview: { type: 'string' }
      },
      required: ['patches', 'preview']
    }
  },
  {
    name: 'polish_apply',
    description: 'Execute mechanical patches so AI-generated pages become maintainable, with backup protection. Each file is backed up before modification. Target is required to enforce file-path boundaries. The run is strictly all-or-nothing: if any patch fails pre-validation, nothing is written and status is "aborted"; an execution-time failure rolls back every file written this run ("rolledBack").',
    inputSchema: {
      type: 'object',
      properties: {
        patches: {
          type: 'array',
          description: 'Patches from polish_diff',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['replace', 'add', 'delete', 'rewrite'] },
              file: { type: 'string' },
              line: { type: 'number' },
              before: { type: 'string', description: 'Expected original text. Required for delete (the expected original line text) and rewrite (the token name to replace).' },
              after: { type: 'string' },
              reason: { type: 'string' },
              findingId: { type: 'string' }
            },
            required: ['file', 'type'],
            allOf: [
              {
                if: { properties: { type: { const: 'delete' } }, required: ['type'] },
                then: { required: ['before'] }
              },
              {
                if: { properties: { type: { const: 'rewrite' } }, required: ['type'] },
                then: { required: ['before'] }
              }
            ]
          }
        },
        target: { type: 'string', description: 'Target directory to resolve and bound relative file paths. Required — patches outside this directory are rejected.' }
      },
      required: ['patches', 'target']
    },
    outputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['applied', 'aborted', 'rolledBack'] },
        applied: { type: 'array' },
        failed: { type: 'array' },
        backupCount: { type: 'number' },
        backups: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              file: { type: 'string' },
              backup: { type: 'string' },
              runId: { type: 'string' }
            },
            required: ['file', 'backup']
          }
        },
        rolledBack: { type: 'array' }
      },
      required: ['status', 'applied', 'failed', 'backupCount', 'backups', 'rolledBack']
    }
  },
  {
    name: 'polish_rollback',
    description: 'Restore files from the backup manifest produced by polish_apply — undo changes when keeping AI-generated pages maintainable. Pass the backups array from an apply result. Only files within the target directory are restored.',
    inputSchema: {
      type: 'object',
      properties: {
        backups: {
          type: 'array',
          description: 'Backup manifest entries from polish_apply output',
          items: {
            type: 'object',
            properties: {
              file: { type: 'string', description: 'File that was backed up' },
              backup: { type: 'string', description: 'Path to the backup file' }
            },
            required: ['file']
          }
        },
        target: { type: 'string', description: 'Target directory to bound the restore. Required — files outside this directory are refused.' }
      },
      required: ['backups', 'target']
    },
    outputSchema: {
      type: 'object',
      properties: {
        restored: { type: 'array' },
        failed: { type: 'array' }
      },
      required: ['restored', 'failed']
    }
  },
  {
    name: 'polish_doctor',
    description: 'Check that optional dependencies are installed for the polish AI-generated-page maintenance toolchain. dembrandt and skills (taste, awesome-design-md, impeccable) are optional — not required for token auditing. Pass { install: true } to install missing ones automatically.',
    inputSchema: {
      type: 'object',
      properties: {
        install: {
          type: 'boolean',
          description: 'If true, install missing optional dependencies automatically'
        }
      }
    },
    outputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string' },
        dependencies: { type: 'array' },
        message: { type: 'string' }
      },
      required: ['status', 'dependencies', 'message']
    }
  },
  {
    name: 'polish_style_lookup',
    description: 'Look up a style target DESIGN.md from the awesome-design-md skill collection so AI-generated pages follow a real design language and stay maintainable. Returns the brand design system content.',
    inputSchema: {
      type: 'object',
      properties: {
        brand: { type: 'string', description: 'Brand name to look up (e.g. "vercel", "stripe", "linear")' }
      }
    },
    outputSchema: {
      type: 'object',
      properties: {
        found: { type: 'boolean' },
        available: { type: 'boolean' },
        source: { type: 'string' },
        brand: { type: 'string' },
        path: { type: 'string' },
        content: { type: 'string' },
        error: { type: 'string' },
        note: { type: 'string' },
        skillDir: { type: 'string' },
        availableBrands: { type: 'array', items: { type: 'string' } }
      },
      required: ['found', 'available', 'source']
    }
  },
  {
    name: 'polish_seed',
    description: 'Make AI-generated pages maintainable: generate a draft tokens.css and tokens.seed.json from repeated literal values (literal clusters) in a directory. Edit names in tokens.seed.json, then run polish confirm to replace literals with var() references. Refuses to overwrite existing tokens.css or tokens.seed.json unless force is true.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Directory path to scan for literal clusters' },
        output: { type: 'string', description: 'Directory to write tokens.css and tokens.seed.json (defaults to the target directory)' },
        force: { type: 'boolean', description: 'Overwrite existing tokens.css / tokens.seed.json' },
        ignore: { type: 'array', items: { type: 'string' }, description: 'Path fragments to skip while scanning (e.g. generated output dirs)' }
      },
      required: ['target']
    },
    outputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string' },
        output: { type: 'string' },
        tokensCss: { type: 'string' },
        seedFile: { type: 'string' },
        outputFiles: { type: 'array', items: { type: 'string' } },
        tokenCount: { type: 'number' },
        clusterCount: { type: 'number' },
        existingCount: { type: 'number' }
      },
      required: ['tokensCss', 'seedFile', 'outputFiles', 'tokenCount', 'clusterCount']
    }
  },
  {
    name: 'polish_vocab',
    description: 'Read-only structured vocabulary from a project root tokens so AI-generated pages stay maintainable: tokens grouped by kind (color/space/radius/font-size) plus gaps (categories with no token). Pass starter for a cold-start vocab from a bundled brand.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Directory or .css file to read root tokens from' },
        starter: { type: 'string', description: 'Bundled brand name for a starter vocab (e.g. "vercel")' }
      }
    },
    outputSchema: {
      type: 'object',
      properties: {
        target: { type: ['string', 'null'] },
        starter: { type: ['object', 'null'] },
        tokens: { type: 'array' },
        byKind: { type: 'object' },
        other: { type: 'array' },
        gaps: { type: 'array', items: { type: 'string' } },
        summary: { type: 'object' }
      },
      required: ['tokens', 'byKind', 'gaps', 'summary']
    }
  },
  {
    name: 'polish_preflight',
    description: 'Read-only generation-time check of code TEXT so hardcoded drift never lands in maintainable AI-generated pages: detects hardcoded literals, matches them against a vocab, suggests token names for unmatched ones, and separately categorizes candidate-marker lines. Never writes files.',
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Code text to check' },
        lang: { type: 'string', description: 'Language: css, scss, less, html, js, jsx, ts, tsx, mjs, cjs, vue, svelte' },
        vocab: { type: 'string', description: 'Optional directory or .css file providing root tokens for matching' }
      },
      required: ['code', 'lang']
    },
    outputSchema: {
      type: 'object',
      properties: {
        target: { type: ['string', 'null'] },
        lang: { type: 'string' },
        vocab: { type: 'object' },
        literals: { type: 'array' },
        candidates: { type: 'array' },
        clean: { type: 'boolean' },
        summary: { type: 'object' }
      },
      required: ['lang', 'vocab', 'literals', 'candidates', 'clean', 'summary']
    }
  }
];

const promptDefinitions = [
  {
    name: 'polish_token_contract',
    description: 'The design token contract for maintainable AI-generated pages: use var(--name) never raw literals; the candidate escape-hatch marker syntax; verify with polish preflight/check.',
    arguments: [
      { name: 'target', description: 'Optional directory or .css file to embed the project root tokens', required: false }
    ]
  }
];

function buildPromptMessages(name, args) {
  const target = args && args.target;
  const text = instructions(target ? { target } : {});
  return {
    description: promptDefinitions[0].description,
    messages: [{ role: 'user', content: { type: 'text', text } }]
  };
}

function sendResult(id, result) {
  const msg = { jsonrpc: '2.0', id, result };
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function sendError(id, code, message) {
  const msg = { jsonrpc: '2.0', id, error: { code, message } };
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function handleMessage(msg) {
  const { id, method, params } = msg;

  if (method === 'initialize') {
    const requested = params && params.protocolVersion;
    sendResult(id, {
      protocolVersion: requested || '2024-11-05',
      capabilities: { tools: {}, prompts: {} },
      serverInfo: { name: 'polish', version: VERSION }
    });
    return;
  }

  if (method === 'tools/list') {
    sendResult(id, { tools: toolDefinitions });
    return;
  }

  if (method === 'tools/call') {
    const name = params && params.name;
    const args = params && params.arguments || {};
    const handler = tools[name];
    if (!handler) {
      sendError(id, -32601, `Unknown tool: ${name}`);
      return;
    }
    try {
      const result = await handler(args);
      const envelope = {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: result
      };
      if (result && result.isError) envelope.isError = true;
      sendResult(id, envelope);
    } catch (err) {
      sendError(id, -32603, err.message || String(err));
    }
    return;
  }

  if (method === 'prompts/list') {
    sendResult(id, { prompts: promptDefinitions });
    return;
  }

  if (method === 'prompts/get') {
    const name = params && params.name;
    if (!name || !promptDefinitions.some(p => p.name === name)) {
      sendError(id, -32601, `Unknown prompt: ${name}`);
      return;
    }
    sendResult(id, buildPromptMessages(name, params.arguments));
    return;
  }

  if (id !== undefined) {
    sendError(id, -32601, `Method not found: ${method}`);
  }
}

import readline from 'node:readline';

const rl = readline.createInterface({ input: process.stdin });
const pending = new Set();

rl.on('line', async (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const p = handleMessage(msg);
  if (p) pending.add(p);
  if (p) p.finally(() => pending.delete(p));
});

rl.on('close', () => {
  setTimeout(() => {
    if (pending.size === 0) process.exit(0);
  }, 100);
});
