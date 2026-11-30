/**
 * Handle polish_preflight tool call.
 * @param {object} params - { code: string (required), lang: string (required), vocab?: string }
 * @param {object} deps - Dependencies
 * @returns {Promise<object>} PreflightResult
 */
import { preflight } from '../preflight.js';

export async function polish_preflight(params, deps) {
  try {
    if (!params.code) throw new Error('code is required');
    if (!params.lang) throw new Error('lang is required');
    return preflight({ code: params.code, lang: params.lang, vocab: params.vocab || null });
  } catch (err) {
    return {
      isError: true,
      content: [{ type: 'text', text: err.message || String(err) }]
    };
  }
}
