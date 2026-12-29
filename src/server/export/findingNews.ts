// What is new in the findings, in the export of a repeated analysis (#164): the mark in the table,
// the gone ones in a table of their own, and in the method note which two were compared and how.

import type { News } from '../findingNews/compare.js';
import { isoDate, csv } from './csv.js';
import { at } from './note.js';
import { originCell } from './origin.js';
import type { Block } from './doc.js';
import {
  COMMENTS_SENTENCE,
  countedWords,
  countLine,
  DIFFERENTLY_SENTENCE,
  EDITED_SENTENCE,
  excludedSinceWords,
  GROUP_RULES,
  KEPT_SENTENCE,
  leftOutWords,
  markWords,
  newsHeadline,
  NO_FINDING_NAMED,
  numbersLine,
  NUMBERS_NOTE,
  readAgainWords,
  readDaysWords,
  SAME_RULE,
  takenOutWords,
  UNCHECKED,
  wordsFor,
  type ChangeAnswerView,
  type ChangeStatement,
} from '../../shared/findingNews.js';
import { modelTextDirection } from '../../shared/textDirection.js';
import { modelName } from '../../shared/subscription.js';

export const NEWS_HEADER = 'compared with the earlier analysis';

export const newsCell = (news: News, number: number): string => {
  const mark = news.view.marks[number];
  return mark ? markWords(mark) : '';
};

/** The findings of the earlier analysis that have no counterpart in this one. */
export function onlyEarlierCsv({ view }: News): string {
  const { origins } = view;
  // Only where comments were read: a comment's words aren't the channel's.
  const saidIn = (cell: string) => (view.comments ? [cell] : []);
  return csv([
    ['number in the earlier analysis', 'group', 'quote', 'translation', ...view.columns.map((c) => c.name), ...(origins ? ['origin then'] : []), 'channel', 'date (UTC)', 'link', ...saidIn('said in'), 'verified', 'excluded'],
    ...view.only.map(({ finding: f, group }) => [
      String(f.number),
      wordsFor(group, f.comment !== undefined),
      f.quote,
      f.translation,
      ...view.columns.map((_, i) => f.values[i]?.value ?? ''),
      ...(origins ? [originCell((f.origins ?? []).map((i) => origins[i]!))] : []),
      f.channel ?? '',
      f.date === null ? '' : isoDate(f.date),
      f.url ?? '',
      ...saidIn(f.comment ? 'comment' : 'post'),
      f.verified ? 'yes' : 'no',
      f.excluded ? 'yes' : 'no',
    ]),
  ]);
}

export function newsNote({ view }: News): Block[] {
  return [
    { h: 3, text: 'What is new' },
    { p: `Compared with the analysis of ${at(view.since.createdAt)} on “${view.since.collection}”, the earlier one.` },
    ...(view.notCompared
      ? [{ p: view.notCompared }]
      : [
          ...(view.readAgain.length ? [{ p: readAgainWords(view.readAgain) }] : []),
          { p: newsHeadline(view.counts) },
          ...view.numbers!.map((n) => ({ p: numbersLine(n, view.comments) })),
          { p: NUMBERS_NOTE, quiet: true as const },
          { p: `${SAME_RULE} ${GROUP_RULES} ${EDITED_SENTENCE} ${KEPT_SENTENCE} ${DIFFERENTLY_SENTENCE}${view.comments ? ` ${COMMENTS_SENTENCE}` : ''}` },
          { list: view.counts.map(countLine) },
          { p: 'The mark of every finding is in findings.csv; only-before.csv lists those of the earlier analysis that have no counterpart here, with their group.', quiet: true as const },
        ]),
  ];
}

const numbered = (words: string, numbers: number[]) => (numbers.length ? [`${words}: ${numbers.map((n) => `#${n}`).join(', ')}`] : []);
const restsOn = (s: ChangeStatement): string =>
  [
    ...(s.now.length + s.before.length === 0 ? [NO_FINDING_NAMED] : [countedWords(s.counts), ...numbered('findings here', s.now), ...numbered('findings there', s.before)]),
    ...(s.takenOut > 0 ? [takenOutWords(s.takenOut)] : []),
  ].join(' · ');

/** The written answers, each with the two analyses it compared. */
export function changeAnswerBlocks(answers: ChangeAnswerView[], language: string): Block[] {
  const dirOf = (text: string) => modelTextDirection(text, language);
  return answers.flatMap((a): Block[] => [
    { h: 2, text: 'What changed since the earlier analysis' },
    { p: `Written ${at(a.writtenAt)} by ${modelName(a.model)}, comparing the analysis of ${at(a.since.createdAt)} on “${a.since.collection}”${a.sinceDeleted ? ', which was deleted since,' : ''} with this one. ${readDaysWords(a)} The numbers are the app’s.`, quiet: true as const },
    ...(a.excludedSince > 0 ? [{ p: excludedSinceWords(a.excludedSince) }] : []),
    ...(a.left ? [{ p: leftOutWords(a.left), quiet: true as const }] : []),
    ...(a.unchecked ? [{ p: UNCHECKED, quiet: true as const }] : []),
    ...a.sections.flatMap((section): Block[] => [
      ...(section.title ? [{ h: 3 as const, text: section.title, dir: dirOf(section.title) }] : []),
      ...section.statements.flatMap((s): Block[] => [{ p: s.text, dir: dirOf(s.text) }, { p: restsOn(s), quiet: true }]),
    ]),
  ]);
}
