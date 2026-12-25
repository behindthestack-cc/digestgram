// What is new in the findings of a repeated analysis (#164): which earlier one it is compared with, the
// numbers of the groups, the written answer, and the findings that are only in the earlier one. Which
// group each finding of this analysis is in stands in the table of findings.

import React from 'react';
import { PenLine } from 'lucide-react';
import { Button, Callout, Card, CardHeader, formatDateTime, formatNumber, Select } from '../ui';
import { expectedUsd } from '../questions/EstimateStart';
import { Findings } from '../questions/Findings';
import type { News } from './useNews';
import {
  COMMENTS_SENTENCE,
  countedWords,
  DIFFERENTLY_SENTENCE,
  excludedWords,
  GROUP_RULES,
  isGone,
  leftOutWords,
  markWords,
  NEWS_WORDS,
  NO_POST_READ,
  NOT_COMPARED,
  readAgainWords,
  SAME_RULE,
  type ChangeAnswerView,
  type NewsAnalysis,
  type NewsView,
} from '../../shared/findingNews';
import { countWords } from '../../shared/words';

const named = (a: NewsAnalysis) => `${formatDateTime(a.createdAt)} · ${a.collection}`;

export function NewsSection({ analysisId, news: { news, answers, price, writing, error, onSince, onWrite } }: { analysisId: string; news: News }) {
  return (
    <>
      <Card>
        <CardHeader title="What is new" subtitle="Against an earlier analysis of the same line." />
        <div className="space-y-3 p-5 text-[13.5px] text-ink">
          {news ? <Comparison view={news} onSince={onSince} /> : <p className="text-muted">There is no earlier analysis of its line any more to compare it with.</p>}
          {news && !news.differs.length ? <Ask price={price} writing={writing} onWrite={onWrite} /> : null}
          {error ? <Callout tone="warn">{error}</Callout> : null}
        </div>
      </Card>
      {answers.map((a) => (
        <Written key={a.since.id} analysisId={analysisId} answer={a} />
      ))}
      {news && !news.differs.length ? <Earlier view={news} /> : null}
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
      {view.differs.length ? (
        <Callout tone="warn">
          {NOT_COMPARED} What differs: {view.differs.join(', ')}.
        </Callout>
      ) : (
        <>
          {view.readAgain.length ? <Callout tone="warn">{readAgainWords(view.readAgain)}</Callout> : null}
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

function Ask({ price, writing, onWrite }: Pick<News, 'price' | 'writing' | 'onWrite'>) {
  if (price === undefined) return null;
  if (typeof price === 'string') return <p className="border-t border-rule pt-3 text-muted">{price}</p>;
  const cost = price.costUsd === null || price.costHighUsd === null ? 'Its price isn’t known.' : `It costs ${expectedUsd(price.costUsd, price.costHighUsd)}.`;
  return (
    <div className="space-y-2 border-t border-rule pt-3">
      <Button variant="primary" size="sm" onClick={onWrite} loading={writing} icon={<PenLine className="h-3.5 w-3.5" />}>
        {writing ? 'Writing' : 'Write what changed'}
      </Button>
      <p className="text-[12.5px] text-muted">
        {cost} {NO_POST_READ}
      </p>
      {price.left ? <p className="text-[12.5px] text-muted">{leftOutWords(price.left)}</p> : null}
    </div>
  );
}

function References({ analysisId, numbers, label }: { analysisId: string | null; numbers: number[]; label: string }) {
  if (numbers.length === 0) return null;
  return (
    <span className="me-3">
      {label}{' '}
      {numbers.map((n) =>
        analysisId ? (
          <a key={n} className="me-1 text-accent underline tabular-nums" href={`#/analysis/${analysisId}/${n}`}>
            [{n}]
          </a>
        ) : (
          <span key={n} className="me-1 tabular-nums">
            [{n}]
          </span>
        ),
      )}
    </span>
  );
}

export function Written({ analysisId, answer: a }: { analysisId: string; answer: ChangeAnswerView }) {
  return (
    <Card>
      <CardHeader title="What changed" subtitle="Written from the findings of two analyses. The numbers under each statement are the app’s." />
      <div className="space-y-4 p-5 text-[14px] leading-relaxed break-words text-ink [overflow-wrap:anywhere]">
        <p className="text-[12.5px] text-muted">
          Compares the analysis of <bdi>{named(a.since)}</bdi> with that of <bdi>{named(a.now)}</bdi>, written {formatDateTime(a.writtenAt)}.
          {a.sinceDeleted ? ' The earlier one was deleted since, so its findings can’t be opened.' : ''}
        </p>
        {a.excludedSince > 0 ? (
          <Callout tone="warn">
            {countWords(a.excludedSince, 'finding was', 'findings were')} excluded after this was written. It stays as it was; write it again for one without.
          </Callout>
        ) : null}
        {a.left ? <p className="text-[12.5px] text-muted">{leftOutWords(a.left)}</p> : null}
        {a.unchecked ? <p className="text-[12.5px] text-muted">The check of new findings against known ones got no usable answer, so a new finding may repeat a claim that was made before.</p> : null}
        {a.sections.map((section, i) => (
          <section key={i} className="space-y-3">
            {section.title ? (
              <h3 dir="auto" className="font-semibold">
                {section.title}
              </h3>
            ) : null}
            {section.statements.map((s, j) => (
              <div key={j}>
                <p dir="auto">{s.text}</p>
                <p className="text-[12.5px] text-muted">{countedWords(s.counts)}</p>
                <p className="text-[12px] text-muted">
                  <References analysisId={analysisId} numbers={s.now} label="now" />
                  <References analysisId={a.sinceDeleted ? null : a.since.id} numbers={s.before} label="before" />
                  {s.takenOut > 0 ? `${countWords(s.takenOut, 'number that it wasn’t given was', 'numbers that it wasn’t given were')} taken out.` : ''}
                </p>
              </div>
            ))}
          </section>
        ))}
      </div>
    </Card>
  );
}

/** The findings of the earlier analysis that have no counterpart, the gone ones first and apart. */
function Earlier({ view }: { view: NewsView }) {
  const table = (title: string, note: string, of: NewsView['only']) =>
    of.length === 0 ? null : (
      <section className="space-y-2">
        <h2 className="text-[15px] font-semibold text-ink">
          {title} ({formatNumber(of.length)})
        </h2>
        <p className="text-[12.5px] text-muted">{note}</p>
        <Findings
          columns={view.columns}
          findings={of.map((o) => o.finding)}
          origins={view.origins}
          withComments={view.comments}
          idPrefix="earlier-"
          marks={Object.fromEntries(of.map((o) => [o.finding.number, { words: markWords({ group: o.group }), href: `#/analysis/${view.since.id}/${o.finding.number}` }]))}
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
