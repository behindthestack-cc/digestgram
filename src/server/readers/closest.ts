// A quote that isn't in its post word for word (#117, #127). No field of the model's answer has a say
// in what becomes of it, and the post's own words are what is shown. In this order:
// 1. The check of quote.ts: the post's wording. Verified.
// 2. It differs in form alone (form.ts), at one place in the post. Verified, "wording corrected".
// 3. The closest passage of the post is nearly the same. Shown, but not verified: the difference may be
//    a "not", a name or a month, and the reader filled the columns from its own words.
//
// The closest passage works in the compared form of quote.ts. It is taken when all of this holds:
// - At least 90 % is the same: 1 - d / L is at least 0.9, where d is the number of characters of the
//   compared form (code points) that have to be inserted, dropped or changed to make the quote of the
//   passage, and L is the length of the longer of the two.
// - The quote has at least 20 such characters, without the quotation marks around it.
// - It neither begins nor ends inside a word or a number (words.ts).
// - There is only one such place: two passages that reach 90 % and don't overlap make none of them it.
//   Of passages that overlap, the one with the largest share that is the same counts, then the shorter
//   one (so that punctuation the reader didn't write stays out), then the earlier one.
// - Its numbers are the quote's: the same numbers in the same order, with their minus, a digit of any
//   script being the digit it is. It is asked of the closest passage only, so that no narrower one gets
//   round a number.
//
// The search yields now and then: a long quote of a repetitive post can take a second (see turns.ts).

import { agreement, digitValue, meaningOf, type Meaning } from './form.js';
import { compared, formOf, isMark, postPieces, quoteFinder, quotePieces, type Compared, type FoundQuote } from './quote.js';

export interface Passage extends FoundQuote {
  /** What the reader wrote, when the passage isn't word for word what it said; otherwise null. */
  readerQuote: string | null;
  /** False where the difference could carry a meaning. */
  verified: boolean;
}

const MIN_CHARACTERS = 20;
/** A quote is a sentence or a few. Beyond this the search would cost more than it can be worth. */
const MAX_CHARACTERS = 2000;
/** With more places to look at than this, the whole post is compared instead. */
const MAX_PLACES = 1000;

const SPACE = 32;
const DIGIT = /\p{Nd}/u;
/** Digits, and signs like ½ and ². A minus belongs to the number unless it joins it to something, as in 10-12. */
const NUMBER = /(?:(?<![\p{L}\p{M}\p{N}])[-−–])?\p{N}+/gu;

const numbersOf = (form: string): string =>
  (form.match(NUMBER) ?? []).map((n) => [...n.replace(/^[−–]/, '-')].map((c) => (DIGIT.test(c) ? digitValue(c) : c)).join('')).join(' ');

const pointsOf = (form: string): Int32Array => Int32Array.from([...form], (c) => c.codePointAt(0)!);

/** Marks at both ends are the reader's, around the quote. One at one end may be the post's. */
function withoutMarksAround(form: string): string {
  let from = 0;
  let to = form.length;
  while (to - from > 1 && isMark(form[from]) && isMark(form[to - 1])) {
    from++;
    to--;
    while (from < to && form[from] === ' ') from++;
    while (from < to && form[to - 1] === ' ') to--;
  }
  return form.slice(from, to);
}

interface Candidate {
  from: number;
  to: number;
  differences: number;
  /** The length of the longer one, the quote or this passage. */
  longer: number;
}

/** Whether `a` counts before `b`: the larger share that is the same, then the shorter, then the earlier one. */
function isBetter(a: Candidate, b: Candidate): boolean {
  const share = a.differences * b.longer - b.differences * a.longer;
  return (share || a.to - a.from - (b.to - b.from) || a.from - b.from) < 0;
}

/** The search for the closest passage of one text. */
function closestFinder(text: string, { form, beginsAt, endsAt }: Compared): (quote: string) => Generator<void, FoundQuote | null> {
  const points = pointsOf(form);
  // Where each code point begins in `form`, and the other way round.
  const offsets = new Int32Array(points.length + 1);
  const indexAt = new Int32Array(form.length + 1);
  points.forEach((point, i) => {
    offsets[i + 1] = offsets[i]! + (point > 0xffff ? 2 : 1);
    indexAt[offsets[i + 1]!] = i + 1;
  });

  /** Where a passage that begins before the code point `i` begins in the original, if it may. */
  const startOf = (i: number) => {
    const at = beginsAt.get(offsets[i]!);
    return points[i] === SPACE ? undefined : at;
  };
  const endOf = (j: number) => {
    const at = endsAt.get(offsets[j]!);
    return points[j - 1] === SPACE ? undefined : at;
  };

  /**
   * The stretches of the post that hold every passage with at most `most` differences: one of
   * `most + 1` pieces of the quote is in such a passage as it is.
   */
  function* stretchesFor(pattern: Int32Array, most: number): Generator<void, [from: number, to: number][]> {
    const m = pattern.length;
    const starts: number[] = [];
    for (let piece = 0; piece <= most; piece++) {
      yield;
      const from = Math.floor((piece * m) / (most + 1));
      const part = String.fromCodePoint(...pattern.subarray(from, Math.floor(((piece + 1) * m) / (most + 1))));
      for (let at = form.indexOf(part); at >= 0; at = form.indexOf(part, at + 1)) {
        starts.push(Math.max(0, indexAt[at]! - from - most));
        if (starts.length > MAX_PLACES) return [[0, points.length]];
      }
    }
    const stretches: [number, number][] = [];
    for (const from of starts.sort((a, b) => a - b)) {
      const to = Math.min(points.length, from + m + 2 * most);
      const last = stretches.at(-1);
      if (last && from <= last[1]) last[1] = Math.max(last[1], to);
      else stretches.push([from, to]);
    }
    return stretches;
  }

  /** Where a passage with at most `most` differences may end, wherever it begins, and the fewest it can have. */
  function* endsFor(pattern: Int32Array, most: number): Generator<void, { at: number; fewest: number }[]> {
    const m = pattern.length;
    const column = new Int32Array(m + 1);
    const ends: { at: number; fewest: number }[] = [];
    for (const [from, to] of yield* stretchesFor(pattern, most)) {
      for (let i = 0; i <= m; i++) column[i] = i;
      // No row below `deepest` can get under `most` in the next column, so none of them is computed.
      let deepest = Math.min(most, m);
      for (let j = from; j < to; j++) {
        if (j % 256 === 0) yield;
        let before = 0;
        const reach = Math.min(deepest + 1, m);
        for (let i = 1; i <= reach; i++) {
          const above = i > deepest ? most + 1 : column[i]!;
          column[i] = Math.min(before + (pattern[i - 1] === points[j] ? 0 : 1), above + 1, column[i - 1]! + 1);
          before = above;
        }
        deepest = reach;
        while (column[deepest]! > most) deepest--;
        if (deepest === m && endOf(j + 1) !== undefined) ends.push({ at: j + 1, fewest: column[m]! });
      }
    }
    return ends;
  }

  /** The passages that count and end at `end`, of those with at most `limit` differences. */
  function passagesTo(end: number, pattern: Int32Array, limit: number): Candidate[] {
    const m = pattern.length;
    const passages: Candidate[] = [];
    const column = new Int32Array(m + 1);
    for (let i = 0; i <= m; i++) column[i] = i;
    // Backwards, start by start. Where the lengths differ by more than `limit`, the distance does
    // too, so only that band of the table is computed.
    for (let start = end - 1; start >= Math.max(0, end - m - limit); start--) {
      const length = end - start;
      const low = Math.max(1, length - limit);
      let before = column[low - 1]!;
      column[low - 1] = low === 1 ? length : limit + 1;
      for (let i = low; i <= Math.min(m, length + limit); i++) {
        const above = column[i]!;
        column[i] = Math.min(before + (pattern[m - i] === points[start] ? 0 : 1), above + 1, column[i - 1]! + 1);
        before = above;
      }
      if (length < m - limit) continue;
      const differences = column[m]!;
      const longer = Math.max(m, length);
      if (differences <= limit && 10 * differences <= longer && startOf(start) !== undefined) {
        passages.push({ from: start, to: end, differences, longer });
      }
    }
    return passages;
  }

  /** The passage that counts, or null if there is none or a second place. */
  function* closest(pattern: Int32Array): Generator<void, Candidate | null> {
    const m = pattern.length;
    // 10 d <= max(m, n) and n <= m + d, so no passage that counts has more than m / 9 differences.
    const most = Math.floor(m / 9);
    if (points.length < m - most) return null;
    const ends = yield* endsFor(pattern, most);

    let best: Candidate | undefined;
    const take = (passages: Candidate[]) => {
      for (const p of passages) if (!best || isBetter(p, best)) best = p;
    };
    let next = 0;
    for (; !best && next < ends.length; next++) {
      yield;
      take(passagesTo(ends[next]!.at, pattern, most));
    }
    if (!best) return null;

    // Two that don't overlap: nobody knows which was meant. Only an end this far on can belong to a second one.
    const firstEnd = best.to;
    const others = ends.slice(next);
    const isFar = (at: number) => at - firstEnd >= m - most;
    for (const { at } of others) {
      if (!isFar(at)) continue;
      yield;
      const passages = passagesTo(at, pattern, most);
      if (passages.some((p) => p.from >= firstEnd)) return null;
      take(passages);
    }
    // The others only matter if they are as good as the best so far. A passage with d differences is
    // at most m + d long, so none with more than `limit` differences is.
    for (const { at, fewest } of others.filter((e) => !isFar(e.at)).sort((a, b) => a.fewest - b.fewest)) {
      yield;
      const limit = Math.min(most, Math.floor((best.differences * m) / (best.longer - best.differences)));
      if (fewest > limit) break;
      take(passagesTo(at, pattern, limit));
    }
    return best;
  }

  return function* (quote) {
    const wanted = withoutMarksAround(formOf(quote));
    const pattern = pointsOf(wanted);
    if (pattern.length < MIN_CHARACTERS || pattern.length > MAX_CHARACTERS) return null;
    const found = yield* closest(pattern);
    if (!found || numbersOf(form.slice(offsets[found.from], offsets[found.to])) !== numbersOf(wanted)) return null;
    const start = startOf(found.from)!;
    const end = endOf(found.to)!;
    return { quote: text.slice(start, end), start, end };
  };
}

/** A search for quotes that differ in form alone: null unless there is exactly one such place. */
function formFinder(text: string, post: Meaning): (quote: string) => FoundQuote | null {
  return (quote) => {
    const wanted = meaningOf(quotePieces(quote));
    if (!/[\p{L}\p{N}]/u.test(wanted.form)) return null;
    let found: { start: number; end: number } | null = null;
    for (let i = post.form.indexOf(wanted.form); i >= 0; i = post.form.indexOf(wanted.form, i + 1)) {
      const start = post.beginsAt.get(i);
      const end = post.endsAt.get(i + wanted.form.length);
      if (start === undefined || end === undefined) continue;
      const around = agreement(wanted, post, i);
      if (!around) continue;
      if (found) return null;
      found = { start: around.start ?? start, end: around.end ?? end };
    }
    return found && withMarks(text, found, quote.trim());
  };
}

const marksOf = (marks: string): string[] => marks.match(/\p{P}\uFE0F?/gu) ?? [];
const DOUBLE_MARK = /["“”„‟«»＂〝〞〟]/;
/** How many more brackets open than close. */
const openBrackets = (text: string): number => (text.match(/[([{（]/g) ?? []).length - (text.match(/[)\]}）]/g) ?? []).length;
const isPaired = (text: string): boolean => text.split(DOUBLE_MARK).length % 2 === 1 && openBrackets(text) === 0;

/**
 * Punctuation is form, so a match leaves it out at both ends. As many of the post's own marks as the
 * reader had there are taken along, so that a question keeps its "?"; one more or fewer where that puts
 * quotation marks and brackets in pairs.
 */
function withMarks(text: string, { start, end }: { start: number; end: number }, wrote: string): FoundQuote {
  // Only marks right beside the passage, and none that hangs on another word.
  const before = marksOf(/(?<![\p{L}\p{N}\p{M}])(?:\p{P}\uFE0F?){0,4}$/u.exec(text.slice(Math.max(0, start - 9), start))?.[0] ?? '');
  const after = marksOf(/^(?:\p{P}\uFE0F?){0,4}(?![\p{L}\p{N}])/u.exec(text.slice(end, end + 9))?.[0] ?? '');
  const wroteBefore = Math.min(before.length, marksOf(/^[\p{P}\s\uFE0F]*/u.exec(wrote)![0]).length);
  const wroteAfter = Math.min(after.length, marksOf(/[\p{P}\s\uFE0F]*$/u.exec(wrote)![0]).length);
  let best = { start, end, cost: Infinity };
  for (let b = before.length; b >= 0; b--) {
    for (let a = after.length; a >= 0; a--) {
      const from = start - before.slice(before.length - b).join('').length;
      const to = end + after.slice(0, a).join('').length;
      const cost = Math.abs(b - wroteBefore) + Math.abs(a - wroteAfter) + (isPaired(text.slice(from, to)) ? 0 : 100);
      if (cost < best.cost) best = { start: from, end: to, cost };
    }
  }
  return { quote: text.slice(best.start, best.end), start: best.start, end: best.end };
}

/**
 * A search for quotes in one text: the quote as it stands there, or else what differs from it in form
 * alone, or else the closest passage, or null. The text is prepared once, and for the second and third
 * only when a quote isn't found before.
 */
export function passageFinder(text: string): (quote: string) => Generator<void, Passage | null> {
  const pieces = postPieces(text);
  const prepared = compared(pieces);
  const exact = quoteFinder(text, prepared);
  let sameMeaning: ReturnType<typeof formFinder> | undefined;
  let closest: ReturnType<typeof closestFinder> | undefined;
  return function* (quote) {
    const found = exact(quote);
    if (found) return { ...found, readerQuote: null, verified: true };
    // Preparing a long post for the second and third takes a while each, so the server gets a turn between.
    if (!sameMeaning) {
      yield;
      sameMeaning = formFinder(text, meaningOf(pieces));
      yield;
    }
    const same = sameMeaning(quote);
    if (same) return { ...same, readerQuote: quote, verified: true };
    closest ??= closestFinder(text, prepared);
    const near = yield* closest(quote);
    return near && { ...near, readerQuote: quote, verified: false };
  };
}
