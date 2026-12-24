// The table of a question's findings. On a narrow screen each finding is a card of its own.

import React, { useState } from 'react';
import { Button, InfoTip, Pill, formatDay, formatNumber } from '../ui';
import type { Column, FindingView } from '../../shared/questions';

const PAGE = 200;
const LABEL = 'block text-[11px] font-semibold tracking-wide text-muted uppercase';

export function Findings({ columns, findings }: { columns: Column[]; findings: FindingView[] }) {
  const [shown, setShown] = useState(PAGE);
  return (
    <div className="space-y-3">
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
              <tr key={f.id} className="block space-y-2 border-rule p-4 align-top not-first:border-t lg:table-row lg:space-y-0 lg:border-t lg:p-0">
                <td className="block align-top lg:table-cell lg:max-w-md lg:min-w-72 lg:px-3 lg:py-3">
                  {f.verified ? null : (
                    <Pill tone="warn" className="mb-1">
                      unverified
                    </Pill>
                  )}
                  <blockquote dir="auto" className="break-words whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">
                    {f.quote}
                  </blockquote>
                  {/* A quote that is already in the language of the translations comes back as it was. */}
                  {f.translation === f.quote ? null : (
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
