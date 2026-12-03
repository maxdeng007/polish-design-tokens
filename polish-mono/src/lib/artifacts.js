/**
 * Generated-artifact markers.
 *
 * Reports are HTML so they can be opened directly, but that also makes them
 * valid scan inputs. Keep a stable marker in every generated report and teach
 * the scanner to skip both marked reports and the legacy default filename.
 */

export const POLISH_REPORT_FILENAME = 'polish-report.html';
export const POLISH_REPORT_GENERATOR = 'polish-design-tokens-report';
export const POLISH_REPORT_MARKER = '<!-- polish:generated-report -->';

/** True when text is a polish-generated HTML report. */
export function isPolishReport(text) {
  if (typeof text !== 'string') return false;
  if (text.includes(POLISH_REPORT_MARKER)) return true;
  return new RegExp(
    `<meta\\s+name=["']generator["']\\s+content=["']${POLISH_REPORT_GENERATOR}["']\\s*\\/?>`,
    'i'
  ).test(text);
}