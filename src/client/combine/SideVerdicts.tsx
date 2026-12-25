// What each side of a combined selection said of a post. Neither is "the" verdict (#160).

import React from 'react';
import { Pill } from '../ui';
import { reasonWords } from '../../shared/reasons';
import type { SideVerdict } from '../../shared/combine';

const STATE_WORDS: Record<SideVerdict['state'], string> = {
  kept: 'kept',
  left_out: 'left out',
  unanswered: 'without an answer',
  never: 'never had this post',
};

export function SideVerdicts({ sides }: { sides: SideVerdict[] }) {
  return (
    <ul className="mt-3 space-y-1">
      {sides.map((s, i) => (
        <li key={i} className="min-w-0 text-[12px] text-muted">
          <span className="flex flex-wrap items-center gap-1.5">
            <bdi className="font-medium break-words text-ink">{s.name}</bdi>
            <Pill tone={s.state === 'kept' ? 'ok' : s.state === 'unanswered' ? 'warn' : 'neutral'} wrap>
              {STATE_WORDS[s.state]}
              {s.reason ? `: ${reasonWords(s.reason)}` : ''}
              {s.jev && s.state !== 'unanswered' ? ` · jev ${s.jev.relevance.toFixed(2)}/${s.jev.signal.toFixed(2)}` : ''}
            </Pill>
            {s.otherText ? <span>judged another text of it</span> : null}
          </span>
          {s.sides ? (
            <div className="ms-3 border-s border-rule ps-2">
              <SideVerdicts sides={s.sides} />
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
