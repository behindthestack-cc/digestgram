// The origin of a post in an export (#162): its column in the tables, the numbers beside the answer as
// the analysis's page has them, and what the method note says of both.

import { NO_ORIGIN, originColumnName, ownNumbers, type OriginsView } from '../../shared/origin.js';
import { noneWords, NOT_TOLD_WORDS, originRowWords, placesAsked, READ_UNKNOWN_WORDS, repeatLines, SEVERAL_WORDS, severalIn, SHARE_RULE_WORDS, statementWords } from '../../shared/originWords.js';
import type { AnalysisView, FindingView } from '../../shared/questions.js';
import { SHARED_TIME_UNKNOWN } from '../../shared/merge.js';
import { unevenSize, unevenTime, type Notice } from '../../shared/combineWarnings.js';
import { neutralised } from './csv.js';
import { referencesOf, type Block, type Text } from './doc.js';
import { isolated } from './note.js';

/**
 * Several origins in one cell, one per line, which no name holds. The cell as a whole is kept from
 * being read as a formula like every other; here each later line is too, for a spreadsheet that splits.
 */
export const originCell = (names: string[]): string =>
  names.length === 0 ? NO_ORIGIN : names.map((name, i) => (i === 0 ? name : neutralised(name))).join('\n');

export const CELL_RULE = 'A cell of several origins has one origin per line, so that a spreadsheet can split it at the line break.';

/** Lines of the app's own words that begin with a name, which may be Persian. */
const inEnglish = (lines: unknown[]) => lines.map(() => 'ltr' as const);

/** Under a statement: a line for each origin; nothing for one of counts alone. */
export function statementOrigins(a: AnalysisView, findings: FindingView[], cited: number[]): Block[] {
  if (!a.origins || cited.length === 0 || placesAsked(a.origins).length === 0) return [];
  const numbers = new Set(cited);
  const of = findings.filter((f) => numbers.has(f.number));
  const origins = a.origins;
  return [
    {
      list: placesAsked(origins).map((place): Text => {
        const own = ownNumbers(of, place);
        return [isolated(origins.names[place]!), `: ${statementWords(origins, of, place)}${own.length > 0 ? ' ·' : ''}`, ...referencesOf(own)];
      }),
      dirs: inEnglish(placesAsked(origins)),
    },
  ];
}

/** A warning of the page as a paragraph; a file has no page to lead to. */
const noticeBlocks = (notice: Notice | null): Block[] => (notice ? [{ p: `${notice.title}: ${notice.unusual} ${notice.meaning} ${notice.tryThis}` }] : []);

const repeatBlocks = ({ names, repeats }: OriginsView): Block[] => {
  const lines = repeats ? repeatLines(names, repeats) : [];
  return lines.length ? [{ list: lines.map(({ name, words }): Text => (name === null ? words : [isolated(name), `: ${words}`])), dirs: inEnglish(lines) }] : [];
};

/** What explains the shares; where there are none, that it isn't known how many posts were read. */
function shareRule(origins: OriginsView): Block[] {
  const several = severalIn(origins) ? [SEVERAL_WORDS] : [];
  if (!origins.read) return [{ p: READ_UNKNOWN_WORDS }, ...several.map((p): Block => ({ p, quiet: true }))];
  return [{ p: [SHARE_RULE_WORDS, ...several].join(' '), quiet: true }];
}

/** The table beside the answer. */
export function originSection(a: AnalysisView, findings: FindingView[]): Block[] {
  const { origins } = a;
  if (!origins) return [];
  return [
    { h: 2, text: originColumnName(a.columns) },
    ...(origins.hidden ? [{ p: NOT_TOLD_WORDS }] : []),
    ...(origins.uneven ? noticeBlocks(unevenTime(origins.sharedTime ?? null)) : []),
    ...noticeBlocks(unevenSize(origins.names.map((name, place) => ({ name, posts: origins.asked[place]!.posts })))),
    ...(origins.sharedTime === null ? [{ p: SHARED_TIME_UNKNOWN }] : []),
    { facts: origins.names.map((name, place): [string, string] => [isolated(name), originRowWords(origins, findings, place)]) },
    ...(origins.none ? [{ p: noneWords(origins.none) }] : []),
    ...repeatBlocks(origins),
    ...shareRule(origins),
  ];
}

export function originNote(a: AnalysisView): Block[] {
  const { origins } = a;
  if (!origins) return [];
  const column = originColumnName(a.columns);
  const what = origins.of === 'sides' ? 'the sides of the combination that kept it' : 'the parts of the merged collection that had it';
  return [
    { h: 3, text: 'The origin of each post' },
    {
      p: `The column “${column}” in findings.csv names for each finding ${what}; for a finding of a comment, those of the post it stands under. It was worked out by code, not by a model. ${CELL_RULE} ${
        origins.hidden
          ? 'The models were told nothing of the origins. Channel names were sent all the same.'
          : 'The readers were told the origins of each post, and the writer the counts for each.'
      }`,
    },
    // Without a written answer the file has no table beside it to say so.
    ...(origins.read ? [] : [{ p: READ_UNKNOWN_WORDS }]),
    ...repeatBlocks(origins),
  ];
}
