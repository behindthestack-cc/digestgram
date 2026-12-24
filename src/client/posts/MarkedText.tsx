// The text of a post with what a search found marked in it.

import React from 'react';

/** How much of a long post is shown before the first found word. */
const BEFORE = 80;

/** Where the shown part of a long post starts, so that the first found word is in it. */
export function excerptStart(text: string, ranges: [number, number][]): number {
  const first = ranges[0]?.[0] ?? 0;
  const head = text.slice(0, first);
  if (head.length <= BEFORE && head.split('\n').length <= 3) return 0;
  const from = Math.max(0, first - BEFORE);
  const line = head.lastIndexOf('\n');
  if (line >= from) return line + 1;
  const space = head.indexOf(' ', from);
  if (space >= 0) return space + 1;
  return new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text).containing(from)!.index;
}

/** `text` from `start` on, the ranges marked. */
export function MarkedText({ text, ranges, start = 0 }: { text: string; ranges: [number, number][]; start?: number }) {
  const pieces: React.ReactNode[] = start > 0 ? ['… '] : [];
  let done = start;
  for (const [from, to] of ranges) {
    if (to <= start) continue;
    pieces.push(text.slice(done, Math.max(done, from)), <mark key={from}>{text.slice(Math.max(done, from), to)}</mark>);
    done = to;
  }
  pieces.push(text.slice(done));
  return <>{pieces}</>;
}
