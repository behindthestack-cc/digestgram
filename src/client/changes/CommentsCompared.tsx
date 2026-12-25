// The numbers of the two comment sets, side by side. Comments aren't compared one by one (#163).

import React from 'react';
import { Card, CardHeader, formatDateTime, formatNumber } from '../ui';
import { MIN_FOR_SHARE, STANCES, shares } from '../../shared/commentNumbers';
import { STANCE_WORDS } from '../comments/words';
import { COMMENTS_DIFFER, type CommentsSide, type SelectionChanges } from '../../shared/changes';
import { countWords } from '../../shared/words';

const KEYS = [...STANCES, 'unsure'] as const;

/** Each stance's share of the comments judged for one, and the hostile ones' of those asked that, as the comments' own page counts them; null under 20. */
function sharesOf({ counts }: CommentsSide) {
  const stances = shares(KEYS.map((k) => counts[k]));
  return stances && counts.hostileOf >= MIN_FOR_SHARE ? [...stances, Math.round((counts.hostile * 100) / counts.hostileOf)] : stances;
}

function ShareCell({ percent, count }: { percent: number | undefined; count: number }) {
  return <td className="py-1 pl-3 whitespace-nowrap">{percent === undefined ? '—' : `${percent === 0 && count > 0 ? 'under 1' : percent}% (${formatNumber(count)})`}</td>;
}

function Side({ label, side }: { label: string; side: CommentsSide | null }) {
  return (
    <div className="min-w-0 rounded-md border border-rule px-3 py-2 text-[13px] text-ink">
      <p className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">{label}</p>
      {side === null ? (
        <p className="text-muted">No comments were fetched.</p>
      ) : (
        <>
          <p>
            {countWords(side.fetched, 'comment')} fetched of {side.existOpen ? 'at least ' : ''}
            {formatNumber(side.exist)}, on {formatDateTime(side.createdAt)}.{' '}
            <a className="text-accent underline" href={`#/comments/${side.setId}`}>
              Open
            </a>
          </p>
          <p className="text-[12.5px] text-muted">{side.asked}</p>
          {side.sets > 1 ? <p className="text-[12.5px] text-muted">This is the newest of {side.sets} sets.</p> : null}
          <p className="text-[12.5px] text-muted">{formatNumber(side.judged)} judged by Jev.</p>
        </>
      )}
    </div>
  );
}

export function CommentsCompared({ sides: [a, b] }: { sides: SelectionChanges['comments'] }) {
  if (!a && !b) return null;
  const [first, second] = [a && sharesOf(a), b && sharesOf(b)];
  return (
    <Card>
      <CardHeader title="Comments" subtitle={COMMENTS_DIFFER} />
      <div className="space-y-3 px-5 py-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Side label="Earlier" side={a} />
          <Side label="Later" side={b} />
        </div>
        {a && b && first && second ? (
          <>
            <p className="text-[12.5px] text-muted">Shares of judged comments. Different comments were read, so a difference of shares may come from the choice.</p>
            <table className="w-full max-w-md text-[13px] text-ink">
              <thead>
                <tr className="text-left text-muted">
                  <th className="py-1 font-normal">Stance</th>
                  <th className="py-1 pl-3 font-normal">Earlier</th>
                  <th className="py-1 pl-3 font-normal">Later</th>
                </tr>
              </thead>
              <tbody>
                {[...KEYS, 'hostile' as const].map((key, i) => (
                  <tr key={key} className="border-t border-rule">
                    <td className="py-1">{key === 'hostile' ? 'Hostile or hateful' : STANCE_WORDS[key]}</td>
                    <ShareCell percent={first[i]} count={a.counts[key]} />
                    <ShareCell percent={second[i]} count={b.counts[key]} />
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : a && b ? (
          <p className="text-[12.5px] text-muted">Shares are shown only where Jev judged at least {MIN_FOR_SHARE} comments in both.</p>
        ) : null}
      </div>
    </Card>
  );
}
