/**
 * Handle polish_vocab tool call.
 * @param {object} params - { target?: string, starter?: string }
 * @param {object} deps - Dependencies
 * @returns {Promise<object>} Vocab
 */
import { vocab, starterVocab } from '../vocab.js';

export async function polish_vocab(params, deps) {
  try {
    if (!params.starter && !params.target) {
      throw new Error('target is required (or pass starter)');
    }
    const starter = params.starter;
    const result = starter
      ? starterVocab(starter)
      : vocab(params.target);
    return result;
  } catch (err) {
    return {
      isError: true,
      content: [{ type: 'text', text: err.message || String(err) }]
    };
  }
}
