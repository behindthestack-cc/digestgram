// What the user typed into the search field, and where it is found. A search looks for its terms in
// normalised texts with plain string search: what was typed never becomes SQL or a regular expression.

import { normalise, normaliseWithPlaces } from './normalise.js';

export interface SearchQuery {
  /** Words and phrases, normalised. A post is found when its normalised text contains all of them. None: no search. */
  terms: string[];
}

/** Each opening quotation mark with those that may close it: English, French, German and Swiss use. */
const QUOTES: Record<string, string> = { '"': '"', '“': '”“', '”': '”', '„': '“”', '«': '»', '»': '«' };

export function readQuery(input: string): SearchQuery {
  const pieces: string[] = [];
  let words = '';
  for (let i = 0; i < input.length; i++) {
    const closing = QUOTES[input[i]!];
    if (closing === undefined) {
      words += input[i];
      continue;
    }
    let end = i + 1;
    while (end < input.length && !closing.includes(input[end]!)) end++;
    // Without its partner a quotation mark only separates words.
    pieces.push(...words.split(/\s+/));
    words = '';
    if (end < input.length) {
      pieces.push(input.slice(i + 1, end));
      i = end;
    }
  }
  pieces.push(...words.split(/\s+/));
  const terms = pieces.map((p) => normalise(p).trim()).filter((term) => term !== '');
  return { terms: [...new Set(terms)] };
}

export function matches(normalisedText: string, query: SearchQuery): boolean {
  return query.terms.every((term) => normalisedText.includes(term));
}

let graphemes: Intl.Segmenter | undefined;

/** The places in `original` to mark, in order and apart from each other, each widened to whole signs. */
export function markedRanges(original: string, query: SearchQuery): [start: number, end: number][] {
  if (query.terms.length === 0) return [];
  const normalised = normaliseWithPlaces(original);
  const signs = (graphemes ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' })).segment(original);
  const found: [number, number][] = [];
  for (const term of query.terms) {
    for (let at = normalised.text.indexOf(term); at >= 0; at = normalised.text.indexOf(term, at + 1)) {
      const [start, end] = normalised.original(at, at + term.length);
      const last = signs.containing(end - 1)!;
      found.push([signs.containing(start)!.index, last.index + last.segment.length]);
    }
  }
  found.sort((a, b) => a[0] - b[0]);
  const ranges: [number, number][] = [];
  for (const [start, end] of found) {
    const previous = ranges[ranges.length - 1];
    if (previous && start <= previous[1]) previous[1] = Math.max(previous[1], end);
    else ranges.push([start, end]);
  }
  return ranges;
}
