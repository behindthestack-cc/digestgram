// Two selections of one collection, side by side.

import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { Callout, Card, Pill, Spinner } from '../ui';
import { PART_STATE_WORDS } from '../names';
import { GroupsCard } from '../compare/GroupsCard';
import { Differences } from '../compare/Differences';
import { SIDES, comparedName } from '../compare/words';
import { PostList } from '../posts/PostList';
import { COMPARE_GROUPS, GROUP_COUNT_KEY, type CompareGroup } from '../../shared/postPages';
import type { Comparison } from '../../shared/compare';

export function ComparePage({ a, b }: { a: string; b: string }) {
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setComparison(null);
    setError(null);
    api
      .compare(a, b)
      .then((r) => {
        if (!cancelled) setComparison(r.compare);
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message);
      });
    return () => {
      cancelled = true;
    };
  }, [a, b]);
  if (error) return <Callout tone="bad">{error}</Callout>;
  if (!comparison) return <Spinner />;
  return <CompareView key={`${comparison.first.id}/${comparison.second.id}`} comparison={comparison} />;
}

export function CompareView({ comparison: c }: { comparison: Comparison }) {
  const names: [string, string] = [comparedName(c.first), comparedName(c.second)];
  // What is opened first: the first group with posts, so that a difference is on screen.
  const [shown, setShown] = useState<{ group: CompareGroup; times: number }>(() => ({
    group: COMPARE_GROUPS.find((g) => c.groups[GROUP_COUNT_KEY[g]] > 0) ?? 'only_first',
    times: 0,
  }));
  const list = useRef<HTMLDivElement>(null);
  const show = (group: CompareGroup) => {
    setShown({ group, times: shown.times + 1 });
    list.current?.scrollIntoView({ behavior: 'smooth' });
  };
  const incomplete = [c.first, c.second].flatMap((s, i) => (s.status === 'finished' ? [] : [{ side: SIDES[i]!, s, name: names[i]! }]));

  return (
    <div className="space-y-5">
      <header>
        <p className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">
          <a className="hover:text-accent" href={`#/project/${c.projectId}`}>
            {c.projectName || 'project'}
          </a>{' '}
          ·{' '}
          <a className="hover:text-accent" href={`#/collection/${c.collectionId}`}>
            collection
          </a>{' '}
          · compare
        </p>
        <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight text-ink">Compare two selections</h1>
        <p className="mt-1 max-w-2xl text-[13px] text-muted">
          Both filtered the same posts. A post is “in” a selection when that selection kept it.
        </p>
      </header>

      <Card>
        <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
          {([c.first, c.second] as const).map((s, i) => (
            <div key={SIDES[i]} className="min-w-0 rounded-md border border-rule px-3 py-2">
              <Pill>{SIDES[i]}</Pill>
              <a className="mt-1 block text-[13.5px] font-medium break-words text-ink hover:text-accent" href={`#/selection/${s.id}`}>
                {names[i]}
              </a>
            </div>
          ))}
        </div>
        <div className="border-t border-rule px-5 py-3">
          <a
            className="inline-flex rounded-md border border-rule bg-card px-2.5 py-1.5 text-[13px] font-medium text-ink hover:bg-[#f3f0e9]"
            href={`#/compare/${c.second.id}/${c.first.id}`}
          >
            Swap the two
          </a>
        </div>
      </Card>

      {incomplete.map(({ side, s, name }) => (
        <Callout key={side} tone="warn" title={`The ${side} selection is ${PART_STATE_WORDS[s.status]}`}>
          {name}:{' '}
          {s.status === 'being_made'
            ? 'the filtering is still running, so the numbers here can change.'
            : 'the filtering did not get to every post.'}{' '}
          Those it didn’t judge are without an answer, not dropped.
        </Callout>
      ))}

      <Differences fields={c.fields} names={names} />
      <GroupsCard groups={c.groups} names={names} onShow={show} />
      <div ref={list} className="scroll-mt-4">
        <PostList
          key={shown.times}
          scope={{ compare: [c.first.id, c.second.id] }}
          names={names}
          initialFilter={{ group: shown.group }}
          title="Posts and both verdicts"
          subtitle="The two numbers after “jev” are relevance and signal, each from 0 to 1. Change the group, channel or reason below."
        />
      </div>
    </div>
  );
}
