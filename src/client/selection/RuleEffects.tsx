// What other rules let in and drop, rule by rule, with examples.

import React from 'react';
import { Card, CardHeader, Spinner, formatNumber } from '../ui';
import { reasonWords } from '../../shared/reasons';
import type { RuleEffect, RuleEffects } from '../../shared/newSelection';
import { countWords } from './words';

export function RuleEffectsCard({ effects, stale }: { effects: RuleEffects; stale: boolean }) {
  const total = (list: RuleEffect[]) => list.reduce((n, e) => n + e.count, 0);
  const letIn = total(effects.letIn);
  const dropped = total(effects.dropped);
  return (
    <Card>
      <CardHeader title="What the new rules change" action={stale ? <Spinner /> : null} />
      <div className="space-y-1 p-5 text-[13px]" aria-live="polite">
        <p className="text-ink">
          They let in <span className="font-semibold tabular-nums">{countWords(letIn, 'post')}</span> and drop{' '}
          <span className="font-semibold tabular-nums">{countWords(dropped, 'post')}</span>.
        </p>
        {effects.wouldAsk > 0 ? (
          <p className="text-muted">
            {formatNumber(effects.wouldAsk)} of the posts let in would be asked: Jev has no answer for them yet, so they are neither kept nor
            dropped until you make the selection.
          </p>
        ) : null}
      </div>
      <Side title="Let in" was effects={effects.letIn} />
      <Side title="Dropped" effects={effects.dropped} />
    </Card>
  );
}

function Side({ title, effects, was }: { title: string; effects: RuleEffect[]; was?: boolean }) {
  if (effects.length === 0) return null;
  return (
    <section className="border-t border-rule">
      <h3 className="bg-[#f7f5ef] px-5 py-2 text-[12px] font-semibold tracking-wide text-muted uppercase">{title}</h3>
      <ul className="divide-y divide-rule">
        {effects.map((effect) => (
          <li key={effect.reason}>
            <details className="px-5 py-2">
              <summary className="cursor-pointer text-[13px] text-ink">
                {was ? 'Were dropped as: ' : ''}
                {effect.reason === 'not_judged' ? 'Never judged' : reasonWords(effect.reason)}{' '}
                <span className="text-muted tabular-nums">({formatNumber(effect.count)})</span>
              </summary>
              <div className="mt-2 space-y-3">
                {effect.examples.map((post) => (
                  <article key={post.url}>
                    <div className="flex flex-wrap items-center gap-x-2 text-[12px] text-muted">
                      <span className="font-medium break-words text-ink" dir="auto">
                        {post.channel}
                      </span>
                      <a className="hover:text-accent" href={post.url} target="_blank" rel="noreferrer">
                        open ↗
                      </a>
                      <span>{new Date(post.date * 1000).toLocaleDateString()}</span>
                    </div>
                    <p dir="auto" className="mt-1 line-clamp-4 text-[13.5px] break-words whitespace-pre-line text-ink/90">
                      {post.text || '(no text)'}
                    </p>
                  </article>
                ))}
              </div>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
