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
  GROUP_RULES,
  leftOutWords,
  markWords,
  NEWS_WORDS,
  NOT_COMPARED,
  readAgainWords,
  SAME_RULE,
  type ChangeAnswerView,
} from '../../shared/findingNews.js';

export const NEWS_HEADER = 'compared with the earlier analysis';

export const newsCell = (news: News, number: number): string => {
  const mark = news.view.marks[number];
  return mark ? markWords(mark) : '';
};

/** The findings of the earlier analysis that have no counterpart in this one. */
export function onlyEarlierCsv({ view }: News): string {
  const { origins } = view;
  return csv([
    ['number in the earlier analysis', 'group', 'quote', 'translation', ...view.columns.map((c) => c.name), ...(origins ? ['origin then'] : []), 'channel', 'date (UTC)', 'link', 'verified', 'excluded'],
    ...view.only.map(({ finding: f, group }) => [
      String(f.number),
      NEWS_WORDS[group],
      f.quote,
      f.translation,
      ...view.columns.map((_, i) => f.values[i]?.value ?? ''),
      ...(origins ? [originCell((f.origins ?? []).map((i) => origins[i]!))] : []),
      f.channel ?? '',
      f.date === null ? '' : isoDate(f.date),
      f.url ?? '',
      f.verified ? 'yes' : 'no',
      f.excluded ? 'yes' : 'no',
    ]),
  ]);
}

export function newsNote({ view }: News): Block[] {
  return [
    { h: 3, text: 'What is new' },
    { p: `Compared with the analysis of ${at(view.since.createdAt)} on “${view.since.collection}”, the earlier one.` },
    ...(view.differs.length
      ? [{ p: `${NOT_COMPARED} What differs: ${view.differs.join(', ')}.` }]
      : [
          ...(view.readAgain.length ? [{ p: readAgainWords(view.readAgain) }] : []),
          { p: `${SAME_RULE} ${GROUP_RULES} ${DIFFERENTLY_SENTENCE}${view.comments ? ` ${COMMENTS_SENTENCE}` : ''}` },
          { list: view.counts.map(countLine) },
          { p: 'The mark of every finding is in findings.csv; only-before.csv lists those of the earlier analysis that have no counterpart here, with their group.', quiet: true as const },
        ]),
  ];
}

/** The written answers, each with the two analyses it compared. */
export function changeAnswerBlocks(answers: ChangeAnswerView[]): Block[] {
  return answers.flatMap((a): Block[] => [
    { h: 2, text: 'What changed since the earlier analysis' },
    { p: `Written ${at(a.writtenAt)} by ${a.model}, comparing the analysis of ${at(a.since.createdAt)} on “${a.since.collection}”${a.sinceDeleted ? ', which was deleted since' : ''} with this one. The numbers are the app’s.`, quiet: true as const },
    ...(a.left ? [{ p: leftOutWords(a.left), quiet: true as const }] : []),
    ...a.sections.flatMap((section): Block[] => [
      ...(section.title ? [{ h: 3 as const, text: section.title }] : []),
      ...section.statements.flatMap((s): Block[] => [
        { p: s.text },
        { p: `${countedWords(s.counts)}${s.now.length ? ` · findings here: ${s.now.map((n) => `#${n}`).join(', ')}` : ''}${s.before.length ? ` · findings there: ${s.before.map((n) => `#${n}`).join(', ')}` : ''}`, quiet: true as const },
      ]),
    ]),
  ]);
}
