// Which posts a choice of findings means. The page shows the numbers with it and the server makes the
// selection with it, so that the two can't differ.

import type { UnifiedName } from './answers.js';
import { NOT_RECORDED, SIDE_WORDS } from './commentSide.js';
import { filterFindings, type FindingFilter } from './findingFilter.js';
import type { Column, FindingView } from './questions.js';
import { markName } from './dayMark.js';

/** What is chosen: the marked findings by their ids, or all under a filter as the page's address has it. */
export type ChoiceRequest = { ids: number[] } | { filter: string };

export interface Choice {
  findings: FindingView[];
  /** Each post once. */
  postIds: number[];
  /** Findings that were asked for but name no post. */
  withoutPost: number;
  excludedLeftOut: number;
}

function choiceOf(asked: FindingView[], excludedLeftOut: number): Choice {
  const findings = asked.filter((f) => f.postId !== null);
  return {
    findings,
    postIds: [...new Set(findings.map((f) => f.postId!))],
    withoutPost: asked.length - findings.length,
    excludedLeftOut,
  };
}

/** A filter in words, as a selection made from it says it. */
export function filterWords(filter: FindingFilter, columns: Column[], findings: FindingView[], origins: string[] = []): string {
  const words: string[] = [];
  const column = (i: string) => columns[Number(i)]?.name ?? 'column';
  if (filter.q.trim() !== '') words.push(`search “${filter.q.trim()}”`);
  if (filter.channel !== null) words.push(`channel ${findings.find((f) => f.channelId === filter.channel)?.channel ?? filter.channel}`);
  if (filter.from !== null) words.push(`from ${filter.from}`);
  if (filter.to !== null) words.push(`to ${filter.to}`);
  if (filter.verified !== null) words.push(filter.verified ? 'verified only' : 'unverified only');
  if (filter.kind) words.push(filter.kind === 'post' ? 'posts only' : 'comments only');
  if (filter.side) words.push(`the comment: ${filter.side === 'unrecorded' ? NOT_RECORDED : SIDE_WORDS[filter.side]}`);
  if (filter.origin !== undefined) words.push(`origin: ${origins[Number(filter.origin)] ?? filter.origin}`);
  if (filter.excluded !== null) words.push(filter.excluded ? 'excluded only' : 'not excluded');
  if (filter.day !== null) words.push(filter.day ? `a ${markName(findings)}` : 'no day marked');
  for (const [i, value] of Object.entries(filter.values)) words.push(`${column(i)}: ${value}`);
  for (const [i, text] of Object.entries(filter.texts)) if (text.trim() !== '') words.push(`${column(i)} contains “${text.trim()}”`);
  return words.join(' · ');
}

/** The marked ones, excluded or not: excluding and marking are two things. */
export const markedChoice = (findings: FindingView[], ids: ReadonlySet<number>): Choice => choiceOf(findings.filter((f) => ids.has(f.id)), 0);

/** All under the filter. Excluded ones are left out, unless the filter asks for them. */
export function filteredChoice(findings: FindingView[], filter: FindingFilter, columns: Column[], names: UnifiedName[] = []): Choice {
  const shown = filterFindings(findings, filter, columns, names);
  if (filter.excluded === true) return choiceOf(shown, 0);
  const kept = shown.filter((f) => !f.excluded);
  return choiceOf(kept, shown.length - kept.length);
}
