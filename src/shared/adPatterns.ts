// The advertising patterns of the prefilter. The server and the form compile them the same way, so
// that a pattern the form accepts is one the server applies.

/**
 * JavaScript's \b only knows ASCII word characters, so \b(розыгрыш) never matches.
 * Replace it with a Unicode-aware boundary assertion.
 */
const UNICODE_BOUNDARY =
  '(?:(?<![\\p{L}\\p{N}_])(?=[\\p{L}\\p{N}_])|(?<=[\\p{L}\\p{N}_])(?![\\p{L}\\p{N}_]))';

/** Throws when the pattern is no regular expression. */
export function compileAdPattern(pattern: string): RegExp {
  // Patterns may carry an inline (?i) flag, which JavaScript does not support.
  const source = pattern.replace(/^\(\?i\)/, '').replace(/\\b/g, UNICODE_BOUNDARY);
  try {
    return new RegExp(source, 'iu');
  } catch {
    // Fall back to the pattern as written if it is not valid under the unicode flag.
    return new RegExp(pattern.replace(/^\(\?i\)/, ''), 'i');
  }
}

/** Why the pattern can't be applied; null when it can. An empty line is no pattern. */
export function patternError(pattern: string): string | null {
  if (pattern.trim() === '') return null;
  try {
    compileAdPattern(pattern);
    return null;
  } catch (err) {
    return (err as Error).message.replace(/^Invalid regular expression: (\/.*\/[a-z]*: )?/s, '');
  }
}

/** The broken patterns with the line each is on, counted from 1. */
export function brokenPatterns(lines: readonly string[]): { line: number; error: string }[] {
  return lines.flatMap((pattern, i) => {
    const error = patternError(pattern);
    return error ? [{ line: i + 1, error }] : [];
  });
}
