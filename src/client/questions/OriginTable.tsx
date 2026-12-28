// Each origin of the posts beside the answer (#162): how much was asked of it, what has findings, and
// the share of its own posts.

import React from 'react';
import { Card, CardHeader } from '../ui';
import { originColumnName } from '../../shared/origin';
import { noneWords, NOT_TOLD_WORDS, originRowWords, READ_UNKNOWN_WORDS, SEVERAL_WORDS, severalIn, SHARE_RULE_WORDS } from '../../shared/originWords';
import type { AnalysisView, FindingView } from '../../shared/questions';
import { SharedTime } from '../merge/words';
import { RepeatLines } from '../posts/RepeatLines';
import { NoticeBox } from '../warnings/NoticeBox';
import { unevenSize } from '../../shared/combineWarnings';

export function OriginTable({ analysis, findings }: { analysis: AnalysisView; findings: FindingView[] }) {
  const origins = analysis.origins;
  if (!origins) return null;
  const rules = [...(origins.read ? [SHARE_RULE_WORDS] : []), ...(severalIn(origins) ? [SEVERAL_WORDS] : [])];
  return (
    <Card>
      <CardHeader title={originColumnName(analysis.columns)} subtitle={origins.of === 'sides' ? 'The two selections that were combined, side by side.' : 'The collections that were merged, side by side.'} />
      <div className="space-y-3 p-5 text-[13.5px] break-words text-ink [overflow-wrap:anywhere]">
        {origins.hidden ? <p className="text-[12.5px] text-muted">{NOT_TOLD_WORDS}</p> : null}
        {origins.sharedTime !== undefined ? <SharedTime sharedTime={origins.sharedTime} uneven={origins.uneven ?? false} projectId={analysis.projectId} /> : null}
        <NoticeBox notice={unevenSize(origins.names.map((name, place) => ({ name, posts: origins.asked[place]!.posts })))} />
        <ul className="space-y-2">
          {origins.names.map((name, place) => (
            <li key={place}>
              <bdi className="font-semibold">{name}</bdi>
              <span className="block text-muted tabular-nums">{originRowWords(origins, findings, place)}</span>
            </li>
          ))}
        </ul>
        {origins.none ? <p>{noneWords(origins.none)}</p> : null}
        <RepeatLines names={origins.names} repeats={origins.repeats} />
        {origins.read ? null : <p>{READ_UNKNOWN_WORDS}</p>}
        {rules.length > 0 ? <p className="text-[12.5px] text-muted">{rules.join(' ')}</p> : null}
      </div>
    </Card>
  );
}
