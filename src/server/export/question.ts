// The files of a question's export: the findings as CSV, the answer and the method note. The note is
// made from the stored snapshot and from what the analysis's page is given, with the same functions.

import { analysisSnapshotJson } from '../db/questions.js';
import { parseQuestionSnapshot, type QuestionSnapshot } from '../snapshot.js';
import {
  answerGroups,
  channelsOf,
  citedByWords,
  countSentence,
  DELETED_WORDS,
  NO_POST_READ_AGAIN,
  onlyPostsWords,
  TAKEN_OVER_FROM,
  emptyAnswerSentence,
  estimatedWords,
  excludedSinceSentence,
  GROUPS_HINT,
  MARKED_EXPLANATION,
  markOf,
  missingAnswerReason,
  promptDetails,
  TRANSLATIONS_NOTE,
  unreadOf,
  UNREAD_CONSEQUENCE,
  unverifiedSentence,
} from '../../shared/analysisWords.js';
import { formatNumber, formatUsd } from '../../shared/format.js';
import { valueText } from '../../shared/snapshotWords.js';
import { countWords } from '../../shared/words.js';
import type { AnalysisView, FindingView, UnverifiedReason } from '../../shared/questions.js';
import { csv, CSV_RULE } from './csv.js';
import { toMarkdown, htmlPage, type Block, type Inline, type Text } from './doc.js';
import { at, originBlocks } from './note.js';

const NOT_VERIFIED: Record<UnverifiedReason, string> = {
  not_in_post: 'the quote isn’t in the post',
  not_in_part: 'the reader named a post it wasn’t given',
  wording_differs: 'the reader changed the wording',
};

const isoDate = (unix: number) => new Date(unix * 1000).toISOString().replace('.000Z', 'Z');
const yes = (v: boolean) => (v ? 'yes' : 'no');

/** The columns of the page in their order, then everything a finding says beside them. */
export function findingsCsv(a: AnalysisView, findings: FindingView[]): string {
  const header = ['number', 'quote', 'translation', ...a.columns.map((c) => c.name), 'channel', 'date (UTC)', 'link', 'verified', 'why not verified', 'wording corrected', 'what the reader wrote', 'excluded', 'why excluded', 'said, not in the list'];
  return csv([
    header,
    ...findings.map((f) => [
      String(f.number),
      f.quote,
      f.translation,
      ...a.columns.map((_, i) => f.values[i]?.value ?? ''),
      f.channel ?? '',
      f.date === null ? '' : isoDate(f.date),
      f.url ?? '',
      yes(f.verified),
      f.verified ? '' : NOT_VERIFIED[f.reason ?? 'not_in_post'],
      yes(f.verified && f.readerQuote !== null),
      f.readerQuote ?? '',
      yes(f.excluded),
      f.excludedReason ?? '',
      a.columns.flatMap((c, i) => (f.values[i]?.said ? [`${c.name}: ${f.values[i]!.said}`] : [])).join('\n'),
    ]),
  ]);
}

const referencesOf = (numbers: number[]): Inline[] => numbers.flatMap((n) => [' ', { href: `#finding-${n}`, text: `[${n}]` }]);

/** The written answer as the page shows it, and the findings it names, so that their numbers lead somewhere. */
function answerBlocks(a: AnalysisView, findings: FindingView[], run: { status: string; error?: string | null } | null): Block[] {
  const blocks: Block[] = [{ h: 1, text: a.question }];
  const unread = unreadOf(a);
  // What wasn't read comes before anything that was found.
  if (a.status !== 'finished') {
    blocks.push({ p: [{ bold: `This analysis is ${a.status === 'running' ? 'still running' : 'incomplete'}.` }, ...(unread ? [` ${unread.title}.`] : [])] });
  }
  const answer = a.answer;
  if (!answer) {
    const why = missingAnswerReason(run);
    blocks.push({ p: [{ bold: 'The answer isn’t written.' }, ...(why ? [` ${why}`] : [])] });
    return blocks;
  }
  if (a.excludedSince > 0) blocks.push({ p: excludedSinceSentence(a.excludedSince) });
  if (answer.model === null) return [...blocks, { p: emptyAnswerSentence(a) }];
  const named = new Set<number>();
  const statement = (text: string, numbers: number[], mark: string | null): Text => {
    numbers.forEach((n) => named.add(n));
    return [text, ...referencesOf(numbers), ...(mark ? [' ', { italic: `(${mark})` }] : [])];
  };
  for (const section of answer.sections) {
    if (section.title) blocks.push({ h: 2, text: section.title });
    for (const s of section.statements) blocks.push({ p: statement(s.text, s.findings, markOf(s)) });
  }
  if (answer.sections.some((section) => section.statements.some(markOf))) blocks.push({ p: MARKED_EXPLANATION, quiet: true });
  const groups = answerGroups(answer);
  if (groups.length > 0) {
    blocks.push({ h: 2, text: 'Findings that say the same' });
    blocks.push({
      list: groups.map((g): Text => {
        g.findings.forEach((n) => named.add(n));
        return [g.text, ` — ${channelsOf(g)}${g.forwards > 0 ? ` · ${countWords(g.forwards, 'forwarded post')}` : ''} ·`, ...referencesOf(g.findings)];
      }),
    });
    blocks.push({ p: GROUPS_HINT, quiet: true });
  }
  blocks.push({ p: TRANSLATIONS_NOTE, quiet: true });
  const cited = findings.filter((f) => named.has(f.number));
  if (cited.length > 0) {
    blocks.push({ h: 2, text: 'The findings it names' });
    for (const f of cited) {
      blocks.push({ h: 3, text: `Finding ${f.number}` }, { quote: f.quote });
      if (f.translation && f.translation !== f.quote && f.translation !== f.readerQuote) blocks.push({ p: ['Translation: ', f.translation] });
      blocks.push({
        p: [
          ...(f.excluded ? ['excluded · '] : []),
          ...(f.url ? [{ href: f.url, text: f.channel ?? f.url }] : [f.channel ?? '']),
          ...(f.date === null ? [] : [` · ${at(isoDate(f.date))}`]),
        ],
        quiet: true,
      });
    }
  }
  return blocks;
}

const numbers = (findings: FindingView[]) => findings.map((f) => `#${f.number}`).join(', ');

/** What the reader and the reconciler were given: models, effort and the wording of the prompt. */
function settingsBlocks(a: AnalysisView, snapshot: QuestionSnapshot): Block[] {
  const effort = (v: string | null) => v ?? 'not set';
  const columns: Text[] = a.columns.map((c) => [
    { bold: c.name },
    ` (${c.type === 'list' ? `one of: ${c.values.join(', ')}` : 'free text'})${c.description ? `: ${c.description}` : ''}`,
  ]);
  return [
    { h: 3, text: 'Prompt, models and settings' },
    {
      facts: [
        ['Question', a.question],
        ['Prompt', a.prompt ? `${a.prompt.name}${promptDetails(a.prompt, at)}` : 'none: the question was typed'],
        ['Instructions to the readers', valueText(snapshot.instructions)],
        ['Language of the answer and the translations', a.language],
        ['Reader model', a.reader],
        ['Reader effort', valueText(snapshot.reasoningEffort, effort)],
        ['Reader temperature', valueText(snapshot.temperature)],
        ['Characters per request to a reader', valueText(snapshot.limits.partChars, formatNumber)],
        ['Most posts per request to a reader', valueText(snapshot.limits.partPosts)],
        ['Wording of the readers’ requests', valueText(snapshot.wording)],
        ['Reconciler model', a.reconciler],
        ['Instructions to the reconciler', valueText(snapshot.reconciler.instructions)],
        ['Reconciler effort', valueText(snapshot.reconciler.reasoningEffort, effort)],
        ['Reconciler temperature', valueText(snapshot.reconciler.temperature)],
        ['Wording of the reconciler’s requests', valueText(snapshot.reconciler.wording)],
      ],
    },
    { h: 4, text: 'Columns' },
    { list: columns },
  ];
}

function findingBlocks(a: AnalysisView, findings: FindingView[]): Block[] {
  const blocks: Block[] = [{ h: 3, text: 'Findings' }, { p: countSentence(a) }];
  if (a.unverified > 0) blocks.push({ p: unverifiedSentence(a.unverified) });
  blocks.push({
    facts: [
      ['Findings', formatNumber(a.findings)],
      ['Unverified', formatNumber(a.unverified)],
      ['Wording corrected', formatNumber(a.corrected)],
      ['Excluded by hand', formatNumber(a.excluded)],
    ],
  });
  const lists: Text[] = [];
  for (const [reason, words] of Object.entries(NOT_VERIFIED)) {
    const of = findings.filter((f) => !f.verified && (f.reason ?? 'not_in_post') === reason);
    if (of.length > 0) lists.push(`Unverified, ${words}: ${numbers(of)}`);
  }
  const corrected = findings.filter((f) => f.verified && f.readerQuote !== null);
  if (corrected.length > 0) lists.push(`Wording corrected (the post’s words are shown for what the reader wrote): ${numbers(corrected)}`);
  const excluded = findings.filter((f) => f.excluded);
  if (excluded.length > 0) {
    lists.push(`Excluded by hand: ${numbers(excluded)}`);
    for (const f of excluded) if (f.excludedReason) lists.push(`Why #${f.number} was excluded: ${f.excludedReason}`);
  }
  if (lists.length > 0) blocks.push({ list: lists });
  blocks.push({ p: `In findings.csv, all findings are listed, also excluded and unverified ones. ${CSV_RULE}`, quiet: true });
  return blocks;
}

export function questionNote(a: AnalysisView, findings: FindingView[]): Block[] {
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(a.id));
  const unread = unreadOf(a);
  const from: Block[] = [
    ...(a.only ? [{ p: `${onlyPostsWords(a.only.posts)}${citedByWords(a.only.kind)}“${a.only.name}”${a.only.deleted ? DELETED_WORDS : ''}.` }] : []),
    ...(a.madeFrom
      ? [{ p: `${TAKEN_OVER_FROM}${a.madeFrom.deleted ? 'an analysis, which was deleted.' : `the analysis of ${at(a.madeFrom.createdAt!)}. ${NO_POST_READ_AGAIN}`}` }]
      : []),
  ];
  return [
    { h: 2, text: 'Method note' },
    {
      p: `Made from what was stored with the analysis of ${at(a.createdAt)}, not by a model. ${TRANSLATIONS_NOTE} Every quote of a finding was checked against its post.`,
      quiet: true,
    },
    ...from,
    { facts: [['State', a.status === 'finished' ? 'finished' : a.status === 'running' ? 'still running' : 'incomplete'], ['Cost', `${formatUsd(a.costUsd)}${estimatedWords(a)}`], ...(a.answer ? [['Answer written', at(a.answer.writtenAt)] as [string, string]] : [])] },
    ...(unread
      ? [
          { h: 3, text: 'Posts not read' } satisfies Block,
          { p: unread.title } satisfies Block,
          { list: unread.reasons.map(([why, n]): Text => (unread.reasons.length > 1 ? `${countWords(n, 'post')}: ${why}` : why)) } satisfies Block,
          ...(a.status === 'running' ? [] : [{ p: UNREAD_CONSEQUENCE } satisfies Block]),
        ]
      : []),
    ...findingBlocks(a, findings),
    ...settingsBlocks(a, snapshot),
    ...originBlocks(a.selectionId),
  ];
}

export function questionFiles(a: AnalysisView, findings: FindingView[], run: { status: string; error?: string | null } | null) {
  const answer = answerBlocks(a, findings, run);
  const note = questionNote(a, findings);
  const whole = [...answer, ...note];
  return {
    'findings.csv': findingsCsv(a, findings),
    'answer.md': toMarkdown(whole),
    'answer.html': htmlPage(a.question, whole),
    // The answer's own HTML carries the note at its end: a second HTML file would repeat it.
    'method.md': toMarkdown(note),
  };
}
