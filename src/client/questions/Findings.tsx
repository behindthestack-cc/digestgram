// The table of a question's findings. On a narrow screen, and beside another analysis, each finding is
// a card of its own.

import React, { useEffect, useState } from 'react';
import { Button, InfoTip, Input, Pill, cx, formatDay, formatNumber } from '../ui';
import { MAX_REASON_LENGTH, type Column, type FindingView } from '../../shared/questions';
import type { UnifiedName } from '../../shared/answers';
import { DayMarkCell } from './DayMarkText';
import { NO_ORIGIN, originColumnName } from '../../shared/origin';
import { OriginNames } from '../posts/OriginNames';
import { SIDE_HINT, sideWords } from '../../shared/commentSide';
import { saidInWords } from '../../shared/analysisWords';
import { COMMENT_FINDINGS_TRANSLATION_NOTE, FINDINGS_TRANSLATION_NOTE } from '../../shared/translationNote';
import { modelTextDirection } from '../../shared/textDirection';

/** Rows at a time: making them is what a filter or a sorting mostly takes. */
const PAGE = 100;
const LABEL = 'block text-[11px] font-semibold tracking-wide text-muted uppercase';
const STRUCK = 'line-through decoration-muted/60';
const SINCE = 'Since the earlier one';

/** A quote that is already in the language of the translations comes back as it was. */
const isTranslated = (f: FindingView): boolean => f.translation !== f.quote && f.translation !== f.readerQuote;

/** A value that begins with a day may be one that the model converted. */
export const isDated = (f: FindingView): boolean => f.values.some(({ value }) => /^\d{4}-\d{2}-\d{2}/.test(value));

export function Findings({
  columns,
  shownColumns,
  findings,
  names = [],
  withComments,
  language,
  origins,
  focus,
  marks,
  stacked = false,
  idPrefix = '',
  marked,
  onMark,
  onOpen,
  onExclude,
  onInclude,
}: {
  columns: Column[];
  /** Column numbers in the order of the view; all of them without it. */
  shownColumns?: number[];
  findings: FindingView[];
  /** Spellings that the answer takes for the same; the table keeps the original. */
  names?: UnifiedName[];
  /** The names of the origins, where posts have one (#162): a column of the app's own. */
  origins?: string[];
  /** Comments were read too, so each finding says whether a post or a comment says it. */
  withComments?: boolean;
  /** The language of the translations and of free text values, where it is known. */
  language?: string;
  /** The number of the finding to show. */
  focus?: number;
  /** What each finding is since an earlier analysis (#164), by number: a column of the app's own. */
  marks?: Record<number, { words: string; href?: string; more?: React.ReactNode }>;
  /** Cards also on a wide screen. */
  stacked?: boolean;
  idPrefix?: string;
  /** The findings marked for a new selection (#113); no marks without `onMark`. */
  marked?: ReadonlySet<number>;
  onMark?: (id: number, on: boolean) => void;
  /** Without it a post can't be opened here, as in a trial. */
  onOpen?: (number: number) => void;
  /** Without these two the marks are shown and can't be changed. */
  onExclude?: (number: number, reason?: string) => void;
  onInclude?: (number: number) => void;
}) {
  const [asked, setShown] = useState(PAGE);
  const at = focus === undefined ? -1 : findings.findIndex((f) => f.number === focus);
  // A finding that is linked to is among those shown.
  const shown = Math.max(asked, at + 1);
  useEffect(() => {
    if (focus !== undefined) document.getElementById(`${idPrefix}finding-${focus}`)?.scrollIntoView({ block: 'center' });
  }, [focus, at >= 0]);
  const wide = (classes: string) => (stacked ? '' : classes);
  const comments = withComments ?? findings.some((f) => f.comment);
  const order = shownColumns ?? columns.map((_, i) => i);
  const cell = cx('block align-top break-words [overflow-wrap:anywhere]', wide('lg:table-cell lg:max-w-56 lg:px-3 lg:py-3'));
  return (
    <div className="space-y-3">
      {findings.some((f) => isTranslated(f) || isDated(f)) ? <p className="text-[12.5px] text-muted">{comments ? COMMENT_FINDINGS_TRANSLATION_NOTE : FINDINGS_TRANSLATION_NOTE}</p> : null}
      <div className="overflow-x-auto rounded-lg border border-rule bg-card">
        <table className={cx('block w-full text-[13px]', wide('lg:table'))}>
          <thead className={cx('hidden', wide('lg:table-header-group'))}>
            <tr className="text-left">
              <th className="px-3 py-2.5 font-semibold">Quote</th>
              {order.map((i) => (
                <th key={i} className="min-w-28 px-3 py-2.5 font-semibold">
                  <span className="inline-flex items-center gap-1">
                    <bdi>{columns[i]!.name}</bdi>
                    {columns[i]!.description ? <InfoTip text={columns[i]!.description} label={columns[i]!.name} /> : null}
                  </span>
                </th>
              ))}
              {comments ? (
                <th className="px-3 py-2.5 font-semibold">
                  <span className="inline-flex items-center gap-1">
                    The comment
                    <InfoTip text={SIDE_HINT} label="The comment" />
                  </span>
                </th>
              ) : null}
              {origins ? <th className="px-3 py-2.5 font-semibold">{originColumnName(columns)}</th> : null}
              {marks ? <th className="min-w-32 px-3 py-2.5 font-semibold">{SINCE}</th> : null}
              <th className="px-3 py-2.5 font-semibold">{comments ? 'From' : 'Post'}</th>
            </tr>
          </thead>
          <tbody className={cx('block', wide('lg:table-row-group'))}>
            {findings.slice(0, shown).map((f) => (
              <tr
                key={f.id}
                id={`${idPrefix}finding-${f.number}`}
                // A click on the row opens the post, unless it was on something of its own or selected text.
                onClick={(e) => {
                  if (!onOpen || f.postId === null || (e.target as HTMLElement).closest('a,button,input,summary,details,label') || window.getSelection()?.toString()) return;
                  onOpen(f.number);
                }}
                className={cx(
                  'block space-y-2 border-rule p-4 align-top not-first:border-t',
                  wide('lg:table-row lg:space-y-0 lg:border-t lg:p-0'),
                  onOpen && f.postId !== null && 'cursor-pointer',
                  f.number === focus && 'bg-[#fdf3d8]',
                  f.excluded && 'text-muted',
                )}
              >
                <td className={cx('block align-top', wide('lg:table-cell lg:max-w-md lg:min-w-72 lg:px-3 lg:py-3'))}>
                  {onMark && f.postId !== null ? (
                    <input
                      type="checkbox"
                      className="me-2 cursor-pointer align-middle"
                      aria-label={`Mark finding ${f.number}`}
                      checked={marked?.has(f.id) ?? false}
                      onChange={(e) => onMark(f.id, e.target.checked)}
                    />
                  ) : null}
                  <span dir="auto" className="me-2 text-[11.5px] font-semibold text-muted tabular-nums">
                    #{f.number}
                  </span>
                  {f.verified ? null : (
                    <Pill tone="warn" className="mb-1">
                      unverified
                    </Pill>
                  )}
                  {f.excluded ? <Pill className="mb-1 ms-1">excluded</Pill> : null}
                  <blockquote dir="auto" className={cx('break-words whitespace-pre-wrap [overflow-wrap:anywhere]', f.excluded ? STRUCK : 'text-ink')}>
                    {f.quote}
                  </blockquote>
                  {f.readerQuote === null ? null : <ReaderVersion wrote={f.readerQuote} verified={f.verified} of={f.comment ? 'comment' : 'post'} />}
                  {isTranslated(f) ? (
                    <>
                      <span className={`${LABEL} mt-2`}>Translation</span>
                      <p dir={modelTextDirection(f.translation, language)} className={cx('break-words [overflow-wrap:anywhere]', f.excluded ? STRUCK : 'text-ink/80')}>
                        {f.translation}
                      </p>
                    </>
                  ) : null}
                </td>
                {order.map((i) => (
                  <td key={i} className={cell}>
                    <bdi className={cx(LABEL, wide('lg:hidden'))}>{columns[i]!.name}</bdi>
                    <span dir={columns[i]!.type === 'text' ? modelTextDirection(f.values[i]?.value ?? '', language) : 'auto'} className={cx('block', f.excluded && STRUCK)}>
                      {f.values[i]?.value || '—'}
                    </span>
                    {f.dayMarks?.filter((m) => m.column === i).map((m) => <DayMarkCell key={m.column} mark={m} />)}
                    {names
                      .filter((n) => n.column === columns[i]!.name && n.value === f.values[i]?.value)
                      .map((n) => (
                        <span key={n.shownAs} className="block text-[12px] text-muted">
                          same as <bdi dir={modelTextDirection(n.shownAs, language)}>{n.shownAs}</bdi>
                        </span>
                      ))}
                    {f.values[i]?.said ? (
                      <span className="block text-[12px] text-muted">
                        The reader said “<bdi>{f.values[i]!.said}</bdi>”, which isn’t in the list.
                      </span>
                    ) : null}
                  </td>
                ))}
                {comments ? (
                  <td className={cx(cell, !f.comment && wide('max-lg:hidden'))}>
                    <span className={cx(LABEL, wide('lg:hidden'))}>The comment</span>
                    <span className={cx('block', f.excluded && STRUCK)}>{f.comment ? sideWords(f.commentSide) : '—'}</span>
                  </td>
                ) : null}
                {origins ? (
                  <td className={cell}>
                    <span className={cx(LABEL, wide('lg:hidden'))}>{originColumnName(columns)}</span>
                    <span className={cx('block', f.excluded && STRUCK)}>
                      {f.origins?.length ? (
                        <>
                          {/* A comment's origin is its post's. */}
                          {f.comment ? 'under a post of ' : null}
                          <OriginNames names={f.origins.map((place) => origins[place]!)} />
                        </>
                      ) : f.origins ? (
                        NO_ORIGIN
                      ) : (
                        '—'
                      )}
                    </span>
                  </td>
                ) : null}
                {marks ? (
                  <td className={cell}>
                    <span className={cx(LABEL, wide('lg:hidden'))}>{SINCE}</span>
                    <span className="block">{marks[f.number]?.words ?? '—'}</span>
                    {marks[f.number]?.href ? (
                      <a className="text-[12.5px] text-accent underline" href={marks[f.number]!.href}>
                        In the earlier analysis
                      </a>
                    ) : null}
                    {marks[f.number]?.more}
                  </td>
                ) : null}
                <td className={cx('block align-top text-[12.5px] text-muted', wide('lg:table-cell lg:px-3 lg:py-3'))}>
                  {f.postId === null ? (
                    'The reader named a post it wasn’t given.'
                  ) : (
                    <>
                      <span className={cx('block break-words', !f.excluded && 'text-ink')}>
                        {comments ? saidInWords(f) : null}
                        <bdi>{f.channel}</bdi>
                      </span>
                      {f.date === null ? null : (
                        <span dir="auto" className={cx('block', wide('lg:whitespace-nowrap'))}>
                          {formatDay(f.date)}
                        </span>
                      )}
                      <span className="flex flex-wrap gap-x-3">
                        {onOpen ? (
                          <button type="button" className="cursor-pointer text-accent underline" onClick={() => onOpen(f.number)}>
                            {f.comment ? 'Stored comment' : 'Stored post'}
                          </button>
                        ) : null}
                        {f.url ? (
                          <a dir="auto" className="text-accent underline" href={f.url} target="_blank" rel="noreferrer">
                            Telegram
                          </a>
                        ) : null}
                      </span>
                    </>
                  )}
                  <Exclusion finding={f} onExclude={onExclude} onInclude={onInclude} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {findings.length > shown ? (
        <Button onClick={() => setShown(shown + PAGE)}>Show more ({formatNumber(findings.length - shown)} left)</Button>
      ) : null}
    </div>
  );
}

/** Excluding takes one click; a reason can be added afterwards. */
function Exclusion({
  finding: f,
  onExclude,
  onInclude,
}: {
  finding: FindingView;
  onExclude?: (number: number, reason?: string) => void;
  onInclude?: (number: number) => void;
}) {
  const [writing, setWriting] = useState(false);
  const [reason, setReason] = useState('');
  const link = 'cursor-pointer underline text-muted hover:text-accent';
  if (!f.excluded) {
    if (!onExclude) return null;
    return (
      <button type="button" className={cx(link, 'mt-1 block')} onClick={() => onExclude(f.number)}>
        Exclude
      </button>
    );
  }
  return (
    <div className="mt-1 space-y-1">
      {f.excludedReason ? (
        <p dir="auto" className="break-words [overflow-wrap:anywhere]">
          Why: <bdi>{f.excludedReason}</bdi>
        </p>
      ) : null}
      {writing && onExclude ? (
        <form
          className="flex flex-wrap gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            setWriting(false);
            onExclude?.(f.number, reason);
          }}
        >
          <Input autoFocus dir="auto" aria-label="Why it is excluded" maxLength={MAX_REASON_LENGTH} className="!w-40 !py-1" value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button size="sm" type="submit">
            Save
          </Button>
        </form>
      ) : null}
      <span className="flex flex-wrap gap-x-3">
        {onInclude ? (
          <button type="button" className={link} onClick={() => onInclude(f.number)}>
            Take back
          </button>
        ) : null}
        {writing || !onExclude ? null : (
          <button
            type="button"
            className={link}
            onClick={() => {
              setReason(f.excludedReason ?? '');
              setWriting(true);
            }}
          >
            {f.excludedReason ? 'Change reason' : 'Add a reason'}
          </button>
        )}
      </span>
    </div>
  );
}

/**
 * Where the quote shows the post's own words and the reader had written something else: what differed,
 * and the reader's version behind it. A difference in form alone (#127) is a small mark; any other is
 * why the finding is unverified.
 */
function ReaderVersion({ wrote, verified, of }: { wrote: string; verified: boolean; of: 'post' | 'comment' }) {
  return (
    <details className={cx('mt-1 text-[12px]', verified ? 'text-muted' : 'text-ink')}>
      <summary className="cursor-pointer underline decoration-dotted underline-offset-2 hover:text-accent">
        {verified ? 'wording corrected' : 'The reader changed the wording, so its answers may rest on the wrong words'}
      </summary>
      <p className="mt-1">These are the {of}’s own words. The reader had written this, and the translation and the columns follow it:</p>
      <p dir="auto" className="mt-1 break-words [overflow-wrap:anywhere]">
        {wrote}
      </p>
    </details>
  );
}
