// The files of a question's export: the findings as CSV, the answer and the method note. The note is
// made from the stored snapshot and from what the analysis's page is given, with the same functions.

import { analysisSnapshotJson } from '../db/questions.js';
import { takenPosts } from '../db/takenOver.js';
import { parseQuestionSnapshot, type QuestionSnapshot } from '../snapshot.js';
import {
  AUTHOR_WORDS,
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
  takenOverSentence,
  takenBackSentence,
  GROUPS_HINT,
  MARKED_EXPLANATION,
  markOf,
  COUNTED_EXPLANATION,
  ofOnePerson,
  statementOfOnePerson,
  saidByWords,
  warns,
  missingAnswerReason,
  promptDetails,
  restsOnSentence,
  saidInWords,
  uncomparedSentence,
  unreadOf,
  UNREAD_CONSEQUENCE,
  unverifiedSentence,
} from '../../shared/analysisWords.js';
import { ANSWER_BEFORE_DAYS, holdsDays, isDayMarked, markName, writtenBeforeDays } from '../../shared/dayMark.js';
import { sideWords } from '../../shared/commentSide.js';
import { formatNumber } from '../../shared/format.js';
import { temperatureShown, valueText } from '../../shared/snapshotWords.js';
import { COMMENT_FINDINGS_TRANSLATION_NOTE, FINDINGS_TRANSLATION_NOTE } from '../../shared/translationNote.js';
import { countWords } from '../../shared/words.js';
import type { LinkedCheck } from '../../shared/linkedCheck.js';
import { scopeWarning } from '../../shared/warnings.js';
import type { Statement } from '../../shared/answers.js';
import type { AnalysisState, AnalysisView, FindingView, UnverifiedReason } from '../../shared/questions.js';
import { csv, CSV_RULE, isoDate } from './csv.js';
import { commentBlocks, HOW_COMMENTS_WERE_READ } from './analysisComments.js';
import { toMarkdown, htmlPage, referencesOf, type Block, type Inline, type Text } from './doc.js';
import { checkOfAnalysis } from '../scopeCheck/linked.js';
import { checkBlocks } from './checkNote.js';
import { readsOnlyCommented } from '../../shared/checkWords.js';
import { at, isolated, originBlocks } from './note.js';
import { originCell, originNote, originSection, statementOrigins } from './origin.js';
import { originColumnName } from '../../shared/origin.js';
import { changeAnswerBlocks, NEWS_HEADER, newsCell, newsNote, onlyEarlierCsv } from './findingNews.js';
import type { News } from '../findingNews/compare.js';
import type { ChangeAnswerView } from '../../shared/findingNews.js';
import { modelTextDirection } from '../../shared/textDirection.js';
import { modelName, priceWords } from '../../shared/subscription.js';

const NOT_VERIFIED: Record<UnverifiedReason, string> = {
  not_in_post: 'the quote isn’t in the post',
  not_in_comment: 'the quote isn’t in the comment',
  not_in_part: 'the reader named a post it wasn’t given',
  no_such_comment: 'the reader named a comment it wasn’t given',
  wording_differs: 'the reader changed the wording',
};

const STATE_WORDS: Record<AnalysisState, string> = { running: 'still running', finished: 'finished', incomplete: 'incomplete' };

const yes = (v: boolean) => (v ? 'yes' : 'no');

const takenCells = (t: { fromName: string; readAt: string } | undefined) => (t ? [t.fromName, isoDate(Date.parse(t.readAt) / 1000)] : ['', '']);

/** The columns of the page in their order, then everything a finding says beside them. */
export function findingsCsv(a: AnalysisView, findings: FindingView[], news: News | null = null): string {
  // Only for a repeated analysis, so that the files of the others stay as they were.
  const compared = news && !news.view.notCompared ? news : null;
  // Only a question that read comments says it: the files of the others stay as they were.
  const saidIn = <T>(cells: T[]): T[] => (a.comments ? cells : []);
  const origin = a.origins?.names;
  const header = ['number', 'quote', 'translation', ...a.columns.map((c) => c.name), ...(origin ? [originColumnName(a.columns)] : []), 'channel', 'date (UTC)', 'link', ...saidIn(['said in', 'author of the comment', 'the comment: side towards the post']), 'verified', 'why not verified', 'wording corrected', 'what the reader wrote', 'excluded', 'why excluded', 'said, not in the list', 'same as'];
  const names = a.answer?.names ?? [];
  // What the table shows under a value, with its column.
  const beside = (f: FindingView, of: (column: string, value: FindingView['values'][number]) => string | undefined) =>
    a.columns.flatMap(({ name }, i) => {
      const said = f.values[i] && of(name, f.values[i]);
      return said ? [`${name}: ${said}`] : [];
    }).join('\n');
  // Only where a column holds full days.
  const days = holdsDays(findings);
  // Only where some were read for an earlier analysis (#161).
  const taken = a.takenOver ? takenPosts(a.id) : null;
  return csv([
    [...header, ...(days ? [markName(findings)] : []), ...(compared ? [NEWS_HEADER] : []), ...(taken ? ['taken over from', 'read on (UTC)'] : [])],
    ...findings.map((f) => [
      String(f.number),
      f.quote,
      f.translation,
      ...a.columns.map((_, i) => f.values[i]?.value ?? ''),
      ...(origin ? [f.origins ? originCell(f.origins.map((place) => origin[place]!)) : ''] : []),
      f.channel ?? '',
      f.date === null ? '' : isoDate(f.date),
      f.url ?? '',
      // The kind of author alone: with a number, sorting the file would gather what one person wrote.
      ...saidIn(
        f.comment
          ? ['comment', f.comment.by ? AUTHOR_WORDS[f.comment.by] : 'deleted', sideWords(f.commentSide)]
          : [f.reason === 'no_such_comment' ? 'a comment, not known which' : 'post', '', ''],
      ),
      yes(f.verified),
      f.verified ? '' : NOT_VERIFIED[f.reason ?? 'not_in_post'],
      yes(f.verified && f.readerQuote !== null),
      f.readerQuote ?? '',
      yes(f.excluded),
      f.excludedReason ?? '',
      beside(f, (_, v) => v.said),
      // Spellings that the answer takes for the same.
      beside(f, (column, v) => names.find((n) => n.column === column && n.value === v.value)?.shownAs),
      ...(days ? [(f.dayMarks ?? []).map((m) => `${a.columns[m.column]!.name}: ${m.long}`).join('\n')] : []),
      ...(compared ? [newsCell(compared, f.number)] : []),
      ...(taken ? takenCells(f.postId === null ? undefined : taken.get(f.postId)) : []),
    ]),
  ]);
}

/** The written answer as the page shows it, and the findings it names, so that their numbers lead somewhere. */
function answerBlocks(a: AnalysisView, findings: FindingView[], run: { status: string; error?: string | null } | null): Block[] {
  const blocks: Block[] = [{ h: 1, text: a.question }];
  const unread = unreadOf(a);
  // What wasn't read comes before anything that was found.
  if (a.status !== 'finished') {
    blocks.push({ p: [{ bold: `This analysis is ${STATE_WORDS[a.status]}.` }, ...(unread ? [` ${unread.title}.`] : [])] });
  }
  const answer = a.answer;
  if (!answer) {
    const why = missingAnswerReason(run);
    blocks.push({ p: [{ bold: 'The answer isn’t written.' }, ...(why ? [` ${why}`] : [])] });
    return blocks;
  }
  if (a.excludedSince > 0) blocks.push({ p: excludedSinceSentence(a.excludedSince) });
  if (a.takenBackSince) blocks.push({ p: takenBackSentence(a.takenBackSince) });
  if (writtenBeforeDays(answer, findings)) blocks.push({ p: ANSWER_BEFORE_DAYS });
  if (answer.model === null) return [...blocks, { p: emptyAnswerSentence(a) }];
  const named = new Set<number>();
  const dirOf = (text: string) => modelTextDirection(text, a.language);
  const statement = (s: Statement): Text => {
    s.findings.forEach((n) => named.add(n));
    const mark = markOf(s);
    const said = saidByWords(s);
    return [
      s.text,
      ...referencesOf(s.findings),
      ...(mark ? [' ', { italic: `(${mark})` }] : []),
      ...(said ? [' — ', ...(statementOfOnePerson(s.said!.comments) ? [{ bold: isolated(said) }] : [isolated(said)])] : []),
    ];
  };
  const restsOn = restsOnSentence(answer);
  if (restsOn) blocks.push({ p: restsOn, quiet: true });
  const uncompared = uncomparedSentence(answer);
  if (uncompared) blocks.push({ p: uncompared, quiet: true });
  for (const section of answer.sections) {
    if (section.title) blocks.push({ h: 2, text: section.title, dir: dirOf(section.title) });
    for (const s of section.statements) blocks.push({ p: statement(s), dir: dirOf(s.text) }, ...statementOrigins(a, findings, s.findings));
  }
  if (answer.sections.some((section) => section.statements.some(warns))) blocks.push({ p: MARKED_EXPLANATION, quiet: true });
  if (answer.sections.some((section) => section.statements.some((s) => s.counted))) blocks.push({ p: COUNTED_EXPLANATION, quiet: true });
  const groups = answerGroups(answer);
  if (groups.length > 0) {
    blocks.push({ h: 2, text: 'Findings that say the same' });
    blocks.push({
      dirs: groups.map((g) => dirOf(g.text)),
      list: groups.map((g): Text => {
        g.findings.forEach((n) => named.add(n));
        // With its values, as on the page: a quote often doesn't say who speaks.
        const values = (g.values ?? []).flatMap((v, i): Inline[] => {
          const text = v.values.join(', ');
          return [`${i > 0 ? ' · ' : ''}${v.column}: `, { text, dir: dirOf(text) }];
        });
        const words = g.comments === undefined ? channelsOf(g) : isolated(channelsOf(g));
        const many = ofOnePerson(g) ? { bold: words } : words;
        return [g.text, ...(values.length > 0 ? [' (', ...values, ')'] : []), ' — ', many, `${g.forwards > 0 ? ` · ${countWords(g.forwards, 'forwarded post')}` : ''} ·`, ...referencesOf(g.findings)];
      }),
    });
    blocks.push({ p: GROUPS_HINT, quiet: true });
  }
  blocks.push(...originSection(a, findings));
  const cited = findings.filter((f) => named.has(f.number));
  if (cited.length > 0) {
    blocks.push({ h: 2, text: 'The findings it names' });
    for (const f of cited) {
      blocks.push({ h: 3, text: `Finding ${f.number}`, id: `finding-${f.number}` }, { quote: f.quote });
      if (f.translation && f.translation !== f.quote && f.translation !== f.readerQuote) blocks.push({ p: ['Translation: ', { text: f.translation, dir: dirOf(f.translation) }] });
      for (const m of f.dayMarks ?? []) blocks.push({ p: `${a.columns[m.column]!.name}: ${m.long}` });
      blocks.push({
        p: [
          ...(f.excluded ? ['excluded · '] : []),
          ...(f.readerQuote === null ? [] : ['wording corrected · ']),
          ...(a.comments && f.comment ? [`the comment: ${sideWords(f.commentSide)} · `] : []),
          ...(a.comments ? [saidInWords(f)] : []),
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

/** The answer says that there was nothing to write it from: no reconciler was asked. */
const nothingToWrite = (a: AnalysisView): boolean => a.answer !== null && a.answer.model === null;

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
        ['Prompt', a.prompt ? `${a.prompt.name}${promptDetails(a.prompt, at)}` : 'none, the question was typed'],
        ['Instructions to the readers', valueText(snapshot.instructions)],
        ['Language of the answer and the translations', a.language],
        ['Reader model', modelName(a.reader)],
        ['Reader effort', valueText(snapshot.reasoningEffort, effort)],
        ['Reader temperature', valueText(temperatureShown(snapshot.temperature, snapshot.models.reader))],
        ['Characters per request to a reader', valueText(snapshot.limits.partChars, formatNumber)],
        ['Most posts per request to a reader', valueText(snapshot.limits.partPosts)],
        ['Wording of the readers’ requests', valueText(snapshot.wording)],
        ...(snapshot.comments
          ? ([
              ['Most comments per post in one request', formatNumber(snapshot.comments.entryComments)],
              ['Most comments per request to a reader', formatNumber(snapshot.comments.partComments)],
              ['Wording of what is said about comments', String(snapshot.comments.wording)],
              ['Wording of what the reconciler is told about comments', String(snapshot.comments.reconcilerWording)],
            ] as [string, string][])
          : []),
        ...(nothingToWrite(a)
          ? []
          : ([
              ['Reconciler model', modelName(a.answer?.model ?? a.reconciler)],
              ['Instructions to the reconciler', valueText(snapshot.reconciler.instructions)],
              ['Reconciler effort', valueText(snapshot.reconciler.reasoningEffort, effort)],
              ['Reconciler temperature', valueText(temperatureShown(snapshot.reconciler.temperature, snapshot.models.reconciler))],
              ['Wording of the reconciler’s requests', valueText(snapshot.reconciler.wording)],
            ] as [string, string | string[]][])),
      ],
    },
    { h: 4, text: 'Columns' },
    { list: columns },
  ];
}

/** How many findings a mark is on, and which. */
const marked = (of: FindingView[]): string => (of.length > 0 ? `${formatNumber(of.length)} (${numbers(of)})` : '0');

function findingBlocks(a: AnalysisView, findings: FindingView[]): Block[] {
  const unverified = Object.entries(NOT_VERIFIED).flatMap(([reason, words]) => {
    const of = findings.filter((f) => !f.verified && (f.reason ?? 'not_in_post') === reason);
    return of.length > 0 ? [`${words}: ${marked(of)}`] : [];
  });
  const excluded = findings.filter((f) => f.excluded);
  const count = countSentence(a);
  return [
    { h: 3, text: 'Findings' },
    ...(count ? [{ p: count }] : []),
    ...(a.unverified > 0 ? [{ p: unverifiedSentence(a.unverified, !!a.comments) }] : []),
    {
      facts: [
        ['Findings', formatNumber(a.findings)],
        ['Unverified', unverified.length > 0 ? unverified : '0'],
        [`Wording corrected (the ${a.comments ? 'words of the post or comment' : 'post’s words'} are shown for what the reader wrote)`, marked(findings.filter((f) => f.verified && f.readerQuote !== null))],
        ['Excluded by hand', marked(excluded)],
        ...(holdsDays(findings) ? ([[`Marked: a ${markName(findings)}`, marked(findings.filter(isDayMarked))]] as [string, string][]) : []),
        ...excluded.flatMap((f): [string, string][] => (f.excludedReason ? [[`Why #${f.number} was excluded`, f.excludedReason]] : [])),
      ],
    },
    { p: `In findings.csv, all findings are listed, also excluded and unverified ones. ${CSV_RULE}`, quiet: true },
  ];
}

/** Who did what, for a reader who has only this file. */
const HOW_IT_WORKS =
  'Models called readers read the posts in parts and noted findings, each with a quote. Code, not a model, then looked for every quote in its post and marked a finding as unverified where it isn’t there.';
const HOW_IT_WAS_ANSWERED = 'The reconciler, a model too, wrote the answer from the findings alone, without unverified and excluded ones.';

export function questionNote(a: AnalysisView, findings: FindingView[], check: LinkedCheck, news: News | null = null): Block[] {
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(a.id));
  const unread = unreadOf(a);
  const from: Block[] = [
    ...(a.only ? [{ p: `${onlyPostsWords(a.only.posts, a.comments?.onlyOf)}${citedByWords(a.only.kind)}“${a.only.name}”${a.only.deleted ? DELETED_WORDS : ''}.` }] : []),
    ...(a.madeFrom
      ? [{ p: `${TAKEN_OVER_FROM}${a.madeFrom.deleted ? 'an analysis, which was deleted.' : `the analysis of ${at(a.madeFrom.createdAt!)}. ${NO_POST_READ_AGAIN}`}` }]
      : []),
    ...(a.takenOver ?? []).map((taken): Block => ({ p: takenOverSentence(taken) })),
  ];
  return [
    { h: 2, text: 'Method note' },
    {
      p: `Made from what was stored with the analysis of ${at(a.createdAt)}, not by a model.`,
      quiet: true,
    },
    { p: [HOW_IT_WORKS, ...(a.comments ? [HOW_COMMENTS_WERE_READ] : []), ...(a.answer?.model ? [HOW_IT_WAS_ANSWERED] : []), a.comments ? COMMENT_FINDINGS_TRANSLATION_NOTE : FINDINGS_TRANSLATION_NOTE].join(' ') },
    ...from,
    ...(a.comments ? commentBlocks(a.comments, a.answer) : []),
    {
      facts: [
        ['State', STATE_WORDS[a.status]],
        ['Cost', `${priceWords(a.costUsd, a.subscriptionTokens)}${estimatedWords(a)}`],
        ['Answer written', nothingToWrite(a) ? 'no, there was nothing to write it from' : a.answer ? at(a.answer.writtenAt) : 'no'],
      ],
    },
    ...(unread
      ? [
          { h: 3, text: 'Posts not read' } satisfies Block,
          { p: unread.title } satisfies Block,
          { list: unread.reasons.map(([why, n]): Text => (unread.reasons.length > 1 ? `${countWords(n, 'post')}: ${why}` : why)) } satisfies Block,
          ...(a.status === 'running' ? [] : [{ p: UNREAD_CONSEQUENCE } satisfies Block]),
        ]
      : []),
    ...findingBlocks(a, findings),
    ...(news ? newsNote(news) : []),
    ...originNote(a),
    ...settingsBlocks(a, snapshot),
    ...checkBlocks(check, 'question', readsOnlyCommented(a)),
    ...originBlocks(a.selectionId),
  ];
}

/** Where the page warns above the answer about its check, the files say it under their title: the note with the numbers is far below. */
function warningBlocks({ check }: LinkedCheck): Block[] {
  const warning = check && scopeWarning(check);
  return warning ? [{ p: `${warning.unusual} The method note below has the numbers.` }] : [];
}

export function questionFiles(
  a: AnalysisView,
  findings: FindingView[],
  run: { status: string; error?: string | null } | null,
  { news = null, changes = [] }: { news?: News | null; changes?: ChangeAnswerView[] } = {},
) {
  const check = checkOfAnalysis(a.id);
  const [title, ...rest] = answerBlocks(a, findings, run);
  const answer = [title!, ...warningBlocks(check), ...rest, ...changeAnswerBlocks(changes, a.language)];
  const note = questionNote(a, findings, check, news);
  const whole = [...answer, ...note];
  return {
    'findings.csv': findingsCsv(a, findings, news),
    ...(news && !news.view.notCompared ? { 'only-before.csv': onlyEarlierCsv(news) } : {}),
    'answer.md': toMarkdown(whole),
    'answer.html': htmlPage(a.question, whole),
    // The answer's own HTML carries the note at its end: a second HTML file would repeat it.
    'method.md': toMarkdown(note),
  };
}
