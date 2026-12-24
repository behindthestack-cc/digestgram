// The name of an export's file: words of the project or the question made safe, with the date.

/** ASCII letters and digits only, so that every system keeps the name as it is. */
export function exportName(words: string, createdAt: string, fallback: string): string {
  const slug = words
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 50)
    .replace(/^-+|-+$/g, '');
  return `digestgram-${slug || fallback}-${createdAt.slice(0, 10)}.zip`;
}
