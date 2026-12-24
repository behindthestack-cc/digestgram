// How amounts are said, on the pages and in the server's texts.

/** "1 post", "5,496 posts", and "— posts" where an old result didn't store the number. */
export const countWords = (n: number | null | undefined, one: string, many = `${one}s`): string =>
  `${n?.toLocaleString('en-US') ?? '—'} ${n === 1 ? one : many}`;

/** The start of a long text on one line. Counted by characters as they are read, so that no emoji is cut in half. */
export function shortened(text: string, max: number): string {
  const characters = [...text.replace(/\s+/g, ' ').trim()];
  return characters.length > max ? `${characters.slice(0, max).join('').trimEnd()}…` : characters.join('');
}
