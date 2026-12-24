// How amounts are said, on the pages and in the server's texts.

/** "1 post", "5,496 posts", and "— posts" where an old result didn't store the number. */
export const countWords = (n: number | null | undefined, one: string, many = `${one}s`): string =>
  `${n?.toLocaleString('en-US') ?? '—'} ${n === 1 ? one : many}`;
