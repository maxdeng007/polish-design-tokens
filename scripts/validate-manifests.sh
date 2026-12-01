#!/usr/bin/env bash
# validate-manifests.sh — validate the MCP distribution manifests (B2).
#
# Validates polish-mono/server.json against the official MCP server schema
# (fetched from the pinned schema URL) and smithery.yaml against the Smithery
# config shape. Repeatable: run locally or in CI.
#
# Requires the polish-mono devDependencies (ajv, ajv-formats, js-yaml).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
command node "$REPO_ROOT/scripts/validate-manifests.mjs"
