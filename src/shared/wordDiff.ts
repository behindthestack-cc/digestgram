// Which words of two versions of a post differ (#163): the longest run of words both have, in order,
// and everything else is marked.

export interface Piece {
  text: string;
  changed: boolean;
}

/**
 * Words, spaces and punctuation each on their own, so that a comma added marks only the comma. The
 * joiners of Persian and other scripts (U+200C, U+200D) stand inside words.
 */
const tokens = (text: string): string[] => text.match(/\s+|[\p{L}\p{M}\p{N}\u200c\u200d]+|./gu) ?? [];

/** A text without what nobody sees: how its letters are composed, invisible signs, kinds of space. */
const seen = (text: string): string => text.normalize('NFC').replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim();

/** Whether a reader would find no difference between two versions that differ. */
export const looksTheSame = (before: string, after: string): boolean => seen(before) === seen(after);

/** A post has at most a few thousand characters; beyond this many words the two are marked whole. */
const MOST = 3000;

function join(list: { text: string; changed: boolean }[]): Piece[] {
  const out: Piece[] = [];
  for (const t of list) {
    const last = out.at(-1);
    if (last && last.changed === t.changed) last.text += t.text;
    else out.push({ ...t });
  }
  return out;
}

export function changedWords(before: string, after: string): { before: Piece[]; after: Piece[] } {
  const [a, b] = [tokens(before), tokens(after)];
  if (a.length > MOST || b.length > MOST) return { before: [{ text: before, changed: true }], after: [{ text: after, changed: true }] };
  // table[i][j]: the longest common run of a from i and b from j.
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
  }
  const sameA = new Set<number>();
  const sameB = new Set<number>();
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) {
      sameA.add(i++);
      sameB.add(j++);
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) i++;
    else j++;
  }
  // A space between two changed words belongs to the change.
  const side = (list: string[], same: Set<number>) =>
    join(list.map((text, i) => ({ text, changed: !same.has(i) || (/^\s+$/.test(text) && i > 0 && i + 1 < list.length && !same.has(i - 1) && !same.has(i + 1)) })));
  return { before: side(a, sameA), after: side(b, sameB) };
}
