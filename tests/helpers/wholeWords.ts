/**
 * The stretch of a post between two places, widened to whole words: what a reader that quotes properly
 * gives. A quote cut inside a word or a number is unverified (#127).
 */
export function wholeWords(text: string, from: number, to: number): string {
  const after = text.slice(to).search(/\s/);
  return text.slice(text.slice(0, from).search(/\S*$/), after < 0 ? text.length : to + after);
}
