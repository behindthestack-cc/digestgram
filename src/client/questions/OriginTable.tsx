// Each origin of the posts beside the answer (#162): how much was asked of it, what has findings, and
// the share of its own posts.

import React from 'react';
import { Card, CardHeader, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import { originNumbers, shareWords, TOO_FEW } from '../../shared/origin';
import type { AnalysisView, FindingView } from '../../shared/questions';
import { SharedTime } from '../merge/words';

export function OriginTable({ analysis, findings }: { analysis: AnalysisView; findings: FindingView[] }) {
  const origins = analysis.origins;
  if (!origins) return null;
  const several = origins.asked.some((a) => a.shared > 0);
  return (
    <Card>
      <CardHeader title="Origin" subtitle={origins.of === 'sides' ? 'The two selections that were combined, side by side.' : 'The collections that were merged, side by side.'} />
      <div className="space-y-3 p-5 text-[13.5px] break-words text-ink [overflow-wrap:anywhere]">
        {origins.hidden ? <p className="text-[12.5px] text-muted">The models weren’t told where the posts came from. The counts are made by the app.</p> : null}
        {origins.uneven ? (
          <>
            <SharedTime sharedTime={origins.sharedTime ?? null} uneven />
            <p className="text-[13px]">A side that covers less time isn’t quieter for it.</p>
          </>
        ) : null}
        <ul className="space-y-2">
          {origins.names.map((name, place) => {
            const asked = origins.asked[place]!;
            const read = origins.read[place]!;
            const n = originNumbers(findings, place);
            const share = shareWords(n.posts, read);
            return (
              <li key={place}>
                <bdi className="font-semibold">{name}</bdi>
                <span className="block text-muted tabular-nums">
                  {countWords(asked.posts, 'post')} asked{read < asked.posts ? `, ${formatNumber(read)} read` : ''} · {countWords(asked.channels, 'channel')} · {countWords(n.posts, 'post')} with findings ·{' '}
                  {share === TOO_FEW ? share : `share ${share}`}
                  {n.comments > 0 ? ` · ${countWords(n.comments, 'comment')} with findings under ${countWords(n.underPosts, 'post')}` : ''}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="text-[12.5px] text-muted">
          The share is of the origin’s own posts that were read. A share is shown from 20 posts on.
          {several ? ' A post of several origins counts under each, so these add up to more than the whole.' : ''}
        </p>
      </div>
    </Card>
  );
}
