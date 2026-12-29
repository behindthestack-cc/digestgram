// What is new in the findings of a repeated analysis (#164): which earlier one it is compared with, the
// numbers of the groups, the written answer, and the findings that are only in the earlier one. Which
// group each finding of this analysis is in stands in the table of findings.

import React from 'react';
import { PenLine } from 'lucide-react';
import { Button, Callout, Card, CardHeader, formatDateTime, formatNumber, Select } from '../ui';
import { expectedUsd } from '../questions/EstimateStart';
import { References } from '../questions/References';
import { Findings } from '../questions/Findings';
import type { News } from './useNews';
import { BothVersions } from './BothVersions';
import { modelTextDirection } from '../../shared/textDirection';
import {
  COMMENTS_SENTENCE,
  countedWords,
  DIFFERENTLY_SENTENCE,
  EDITED_SENTENCE,
  excludedWords,
  excludedSinceWords,
  GROUP_RULES,
  hasVersions,
  isGone,
  KEPT_SENTENCE,
  leftOutWords,
  NEWS_WORDS,
  newsHeadline,
  NO_FINDING_NAMED,
  numbersLine,
  NUMBERS_NOTE,
  NO_POST_READ,
  readAgainWords,
  readDaysWords,
  SAME_RULE,
  takenOutWords,
  UNCHECKED,
  usedWords,
  wordsFor,
  type ChangeAnswerView,
  type NewsAnalysis,
  type NewsView,
} from '../../shared/findingNews';
import { priceWords, spentAnything } from '../../shared/subscription';

const named = (a: NewsAnalysis) => `${formatDateTime(a.createdAt)} · ${a.collection}`;

export const sectionId = (idPrefix: string): string => `${idPrefix}what-is-new`;

export function NewsSection({
  analysisId,
  language,
  idPrefix = '',
  stacked = false,
  news: { news, answers, runs, price, writing, error, onSince, onWrite, notLoaded },
}: {
  analysisId: string;
  /** What the models wrote in. */
  language: string;
  /** Keeps two of these on one page apart. */
  idPrefix?: string;
  /** Beside another analysis: narrow, so cards. */
  stacked?: boolean;
  news: News;
}) {
  if (notLoaded) {
    return (
      <section aria-label="What is new">
        <Card>
          <CardHeader title="What is new" />
          <div className="space-y-1 p-5 text-[13.5px] text-ink">
            <p>Whether there is anything new couldn’t be loaded.</p>
            <p className="break-words text-muted">{error}</p>
          </div>
        </Card>
      </section>
    );
  }
  return (
    <>
      <section id={sectionId(idPrefix)} tabIndex={-1} aria-label="What is new" className="scroll-mt-16">
        <Card>
          <CardHeader title="What is new" subtitle="Compared with an earlier analysis of the same question." />
          <div className="space-y-3 p-5 text-[13.5px] text-ink">
            {news ? <Comparison view={news} onSince={onSince} /> : <p className="text-muted">The earlier analyses it could be compared with were deleted.</p>}
            {news && !news.notCompared ? <Ask counts={news.counts} again={answers.some((a) => a.since.id === news.since.id)} price={price} writing={writing} onWrite={onWrite} /> : null}
            {error ? <Callout tone="warn">{error}</Callout> : null}
            {runs ? (
              <p className="text-[12.5px] text-muted">
                {spentAnything(runs) ? `Writing what changed has cost ${priceWords(runs.costUsd, runs.subscriptionTokens)} so far, apart from the cost of the analysis. ` : ''}
                <a className="text-accent underline" href={`#/run/${runs.id}`}>
                  {writing ? 'Follow or cancel it' : 'Its run log'}
                </a>
              </p>
            ) : null}
          </div>
        </Card>
      </section>
      {answers.map((a) => (
        <Written key={a.since.id} analysisId={analysisId} language={language} answer={a} />
      ))}
      {news && !news.notCompared ? <Earlier analysisId={analysisId} language={language} view={news} stacked={stacked} idPrefix={`${idPrefix}earlier-`} /> : null}
    </>
  );
}

function Comparison({ view, onSince }: { view: NewsView; onSince: (id: string) => void }) {
  return (
    <>
      <label className="flex flex-wrap items-center gap-2">
        <span>Compared with</span>
        {view.choices.length > 1 ? (
          <Select aria-label="The earlier analysis" className="!w-auto max-w-full" value={view.since.id} onChange={(e) => onSince(e.target.value)}>
            {view.choices.map((c) => (
              <option key={c.id} value={c.id}>
                {named(c)}
              </option>
            ))}
          </Select>
        ) : (
          <bdi>{named(view.since)}</bdi>
        )}
        <a className="text-accent underline" href={`#/analysis/${view.since.id}`}>
          Open it
        </a>
      </label>
      {view.notCompared ? (
        <Callout tone="warn">{view.notCompared}</Callout>
      ) : (
        <>
          {view.readAgain.length ? <Callout tone="warn">{readAgainWords(view.readAgain)}</Callout> : null}
          <p className="text-[15px] font-semibold">{newsHeadline(view.counts)}</p>
          <div className="overflow-x-auto">
            <table className="w-full max-w-2xl">
              <thead>
                <tr className="text-left">
                  <th className="py-1 pe-3 font-semibold">Findings</th>
                  <th className="px-2 py-1 text-right font-semibold">Now</th>
                  <th className="py-1 ps-2 text-right font-semibold">Before</th>
                </tr>
              </thead>
              <tbody>
                {view.counts.map((c) => (
                  <tr key={c.group} className="border-t border-rule align-top">
                    <td className="py-1.5 pe-3 break-words">
                      {NEWS_WORDS[c.group]}
                      {excludedWords(c) ? <span className="block text-[12px] text-muted">{excludedWords(c)}</span> : null}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{formatNumber(c.now)}</td>
                    <td className="py-1.5 ps-2 text-right tabular-nums">{formatNumber(c.before)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {view.numbers ? (
            <div>
              {view.numbers.map((n) => (
                <p key={n.origin}>{numbersLine(n, view.comments)}</p>
              ))}
              <p className="text-[12.5px] text-muted">{NUMBERS_NOTE}</p>
            </div>
          ) : null}
          {view.counts.some((c) => c.group === 'known_edited') ? <p className="text-[12.5px] text-muted">{EDITED_SENTENCE}</p> : null}
          {view.counts.some((c) => c.group === 'new_kept' || c.group === 'gone_not_kept') ? <p className="text-[12.5px] text-muted">{KEPT_SENTENCE}</p> : null}
          {view.counts.some((c) => c.group === 'differently') ? <p className="text-[12.5px] text-muted">{DIFFERENTLY_SENTENCE}</p> : null}
          {view.counts.some((c) => c.group === 'cant_comment') ? <p className="text-[12.5px] text-muted">{COMMENTS_SENTENCE}</p> : null}
          <details className="text-[12.5px] text-muted">
            <summary className="cursor-pointer underline">How the groups are decided</summary>
            <p className="mt-1">
              {GROUP_RULES} {SAME_RULE}
            </p>
          </details>
        </>
      )}
    </>
  );
}

function Ask({ counts, again, price, writing, onWrite }: Pick<News, 'price' | 'writing' | 'onWrite'> & Pick<NewsView, 'counts'> & { again: boolean }) {
  if (price === undefined) return null;
  if (typeof price === 'string') return <p className="border-t border-rule pt-3 text-muted">{price}</p>;
  const cost = price.costUsd === null || price.costHighUsd === null ? 'Its price isn’t known.' : `It costs ${expectedUsd(price.costUsd, price.costHighUsd)}.`;
  const used = usedWords(price.used, counts);
  return (
    <div className="space-y-2 border-t border-rule pt-3">
      <Button variant="primary" size="sm" onClick={onWrite} loading={writing} icon={<PenLine className="h-3.5 w-3.5" />}>
        {writing ? 'Writing' : again ? 'Write it again' : 'Write what changed'}
      </Button>
      <p className="text-[12.5px] text-muted">
        {cost} {NO_POST_READ}
      </p>
      {used ? <p className="text-[12.5px] text-muted">{used}</p> : null}
      {price.left ? <p className="text-[12.5px] text-muted">{leftOutWords(price.left)}</p> : null}
    </div>
  );
}

/** The findings of one of the two analyses; null for one that was deleted, where no link leads anywhere. */
function Named({ analysisId, numbers, label }: { analysisId: string | null; numbers: number[]; label: string }) {
  if (numbers.length === 0) return null;
  return (
    <span className="me-3">
      {label} {analysisId ? <References analysisId={analysisId} findings={numbers} /> : numbers.map((n) => `[${n}]`).join(' ')}
    </span>
  );
}

export function Written({ analysisId, language, answer: a }: { analysisId: string; language: string; answer: ChangeAnswerView }) {
  return (
    <Card>
      <CardHeader title="What changed" subtitle="Written from the findings of two analyses. The numbers under each statement are the app’s." />
      <div className="space-y-4 p-5 text-[14px] leading-relaxed break-words text-ink [overflow-wrap:anywhere]">
        <p className="text-[12.5px] text-muted">
          Compares the analysis of <bdi>{named(a.since)}</bdi> with that of <bdi>{named(a.now)}</bdi>, written {formatDateTime(a.writtenAt)} for {priceWords(a.costUsd, a.subscriptionTokens)}. {readDaysWords(a)}
          {a.sinceDeleted ? ' The earlier one was deleted since, so its findings can’t be opened.' : ''}
        </p>
        {a.excludedSince > 0 ? (
          <Callout tone="warn">
            {excludedSinceWords(a.excludedSince)}{a.sinceDeleted ? '' : ' Write it again for one without.'}
          </Callout>
        ) : null}
        {a.left ? <p className="text-[12.5px] text-muted">{leftOutWords(a.left)}</p> : null}
        {a.unchecked ? <p className="text-[12.5px] text-muted">{UNCHECKED}</p> : null}
        {a.sections.map((section, i) => (
          <section key={i} className="space-y-3">
            {section.title ? (
              <h3 dir={modelTextDirection(section.title, language)} className="font-semibold">
                {section.title}
              </h3>
            ) : null}
            {section.statements.map((s, j) => (
              <div key={j}>
                <p dir={modelTextDirection(s.text, language)}>{s.text}</p>
                <p className={s.now.length + s.before.length ? 'text-[12.5px] text-muted' : 'text-[12.5px] text-warn'}>
                  {s.now.length + s.before.length ? countedWords(s.counts) : NO_FINDING_NAMED}
                </p>
                <div className="text-[12px] text-muted">
                  <Named analysisId={analysisId} numbers={s.now} label="now" />
                  <Named analysisId={a.sinceDeleted ? null : a.since.id} numbers={s.before} label="before" />
                  {s.takenOut > 0 ? takenOutWords(s.takenOut) : ''}
                </div>
              </div>
            ))}
          </section>
        ))}
      </div>
    </Card>
  );
}

/** The findings of the earlier analysis that have no counterpart, the gone ones first and apart. */
function Earlier({ analysisId, language, view, idPrefix, stacked }: { analysisId: string; language: string; view: NewsView; idPrefix: string; stacked: boolean }) {
  const table = (title: string, note: string, of: NewsView['only']) =>
    of.length === 0 ? null : (
      <section className="space-y-2">
        <h2 className="text-[15px] font-semibold text-ink">
          {title} ({formatNumber(of.length)})
        </h2>
        <p className="text-[12.5px] text-muted">{note}</p>
        <Findings
          columns={view.columns}
          language={language}
          findings={of.map((o) => o.finding)}
          origins={view.origins}
          withComments={view.comments}
          stacked={stacked}
          idPrefix={idPrefix}
          marks={Object.fromEntries(
            of.map(({ finding: { number, comment }, group }) => [
              number,
              {
                words: wordsFor(group, comment !== undefined),
                href: `#/analysis/${view.since.id}/${number}`,
                more: hasVersions(group) ? <BothVersions analysisId={analysisId} since={view.since.id} of="before" number={number} /> : undefined,
              },
            ]),
          )}
        />
      </section>
    );
  return (
    <>
      {table('No longer there', 'Findings of the earlier analysis that are gone, each with why.', view.only.filter((o) => isGone(o.group)))}
      {table('Only in the earlier analysis, not counted as gone', 'Nothing says that these changed.', view.only.filter((o) => !isGone(o.group)))}
    </>
  );
}
