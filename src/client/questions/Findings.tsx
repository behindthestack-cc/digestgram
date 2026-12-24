// The table of a question's findings. On a narrow screen each finding is a card of its own.

import React, { useEffect, useState } from 'react';
import { Button, InfoTip, Pill, cx, formatDay, formatNumber } from '../ui';
import type { UnifiedName } from '../../shared/answers';
import type { Column, FindingView } from '../../shared/questions';
import { TRANSLATION_NOTE } from '../../shared/translationNote';

const PAGE = 200;
const LABEL = 'block text-[11px] font-semibold tracking-wide text-muted uppercase';

export function Findings({
  columns,
  findings,
  names = [],
  focus,
}: {
  columns: Column[];
  findings: FindingView[];
  /** Spellings that the answer takes for the same; the table keeps the original. */
  names?: UnifiedName[];
  /** The number of the finding to show. */
  focus?: number;
}) {
  const [asked, setShown] = useState(PAGE);
  const at = focus === undefined ? -1 : findings.findIndex((f) => f.number === focus);
  // A finding that is linked to is among those shown.
  const shown = Math.max(asked, at + 1);
  useEffect(() => {
    if (focus !== undefined) document.getElementById(`finding-${focus}`)?.scrollIntoView({ block: 'center' });
  }, [focus, at >= 0]);
  return (
    <div className="space-y-3">
      {findings.some((f) => f.translation !== f.quote && f.translation !== f.readerQuote) ? (
        <p className="text-[12.5px] text-muted">{TRANSLATION_NOTE}</p>
      ) : null}
      <div className="overflow-x-auto rounded-lg border border-rule bg-card">
        <table className="block w-full text-[13px] lg:table">
          <thead className="hidden lg:table-header-group">
            <tr className="text-left">
              <th className="px-3 py-2.5 font-semibold">Quote</th>
              {columns.map((c) => (
                <th key={c.name} className="min-w-28 px-3 py-2.5 font-semibold">
                  <span className="inline-flex items-center gap-1">
                    <bdi>{c.name}</bdi>
                    {c.description ? <InfoTip text={c.description} label={c.name} /> : null}
                  </span>
                </th>
              ))}
              <th className="px-3 py-2.5 font-semibold">Post</th>
            </tr>
          </thead>
          <tbody className="block lg:table-row-group">
            {findings.slice(0, shown).map((f) => (
              <tr
                key={f.id}
                id={`finding-${f.number}`}
                className={cx(
                  'block space-y-2 border-rule p-4 align-top not-first:border-t lg:table-row lg:space-y-0 lg:border-t lg:p-0',
                  f.number === focus && 'bg-[#fdf3d8]',
                )}
              >
                <td className="block align-top lg:table-cell lg:max-w-md lg:min-w-72 lg:px-3 lg:py-3">
                  <span className="mr-2 text-[11.5px] font-semibold text-muted tabular-nums">#{f.number}</span>
                  {f.verified ? null : (
                    <Pill tone="warn" className="mb-1">
                      unverified
                    </Pill>
                  )}
                  <blockquote dir="auto" className="break-words whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">
                    {f.quote}
                  </blockquote>
                  {f.readerQuote === null ? null : <ReaderVersion wrote={f.readerQuote} verified={f.verified} />}
                  {/* A quote that is already in the language of the translations comes back as it was. */}
                  {f.translation === f.quote || f.translation === f.readerQuote ? null : (
                    <>
                      <span className={`${LABEL} mt-2`}>Translation</span>
                      <p dir="auto" className="break-words text-ink/80 [overflow-wrap:anywhere]">
                        {f.translation}
                      </p>
                    </>
                  )}
                </td>
                {columns.map((c, i) => (
                  <td key={c.name} className="block align-top break-words [overflow-wrap:anywhere] lg:table-cell lg:max-w-56 lg:px-3 lg:py-3">
                    <bdi className={`${LABEL} lg:hidden`}>{c.name}</bdi>
                    <span dir="auto" className="block">
                      {f.values[i]?.value || '—'}
                    </span>
                    {names
                      .filter((n) => n.column === c.name && n.value === f.values[i]?.value)
                      .map((n) => (
                        <span key={n.shownAs} className="block text-[12px] text-muted">
                          same as <bdi>{n.shownAs}</bdi>
                        </span>
                      ))}
                    {f.values[i]?.said ? (
                      <span className="block text-[12px] text-muted">
                        The reader said “<bdi>{f.values[i]!.said}</bdi>”, which isn’t in the list.
                      </span>
                    ) : null}
                  </td>
                ))}
                <td className="block align-top text-[12.5px] text-muted lg:table-cell lg:px-3 lg:py-3">
                  {f.postId === null ? (
                    'The reader named a post it wasn’t given.'
                  ) : (
                    <>
                      <span className="block break-words text-ink">
                        <bdi>{f.channel}</bdi>
                      </span>
                      <span className="block lg:whitespace-nowrap">{formatDay(f.date!)}</span>
                      {f.url ? (
                        <a className="text-accent underline" href={f.url} target="_blank" rel="noreferrer">
                          Open post
                        </a>
                      ) : null}
                    </>
                  )}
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

/**
 * Where the quote shows the post's own words and the reader had written something else: what differed,
 * and the reader's version behind it. A difference in form alone (#127) is a small mark; any other is
 * why the finding is unverified.
 */
function ReaderVersion({ wrote, verified }: { wrote: string; verified: boolean }) {
  return (
    <details className={cx('mt-1 text-[12px]', verified ? 'text-muted' : 'text-ink')}>
      <summary className="cursor-pointer underline decoration-dotted underline-offset-2 hover:text-accent">
        {verified ? 'wording corrected' : 'The reader changed the wording, so its answers may rest on the wrong words'}
      </summary>
      <p className="mt-1">These are the post’s own words. The reader had written this, and the translation and the columns follow it:</p>
      <p dir="auto" className="mt-1 break-words [overflow-wrap:anywhere]">
        {wrote}
      </p>
    </details>
  );
}
