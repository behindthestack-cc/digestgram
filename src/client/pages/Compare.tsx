// Two selections of one collection, side by side.

import React, { useEffect, useRef, useState } from 'react';
import { api, loadFailure } from '../api';
import { Callout, Card, Pill, Spinner } from '../ui';
import { PART_STATE_WORDS, selectionName } from '../names';
import { quietGap } from '../warnings/ofSelection';
import { changesOf, combinationOf, hasNoCriteria, sourceSelectionId } from '../../shared/madeFrom';
import { GroupsCard } from '../compare/GroupsCard';
import { AskAgain } from '../selection/AskAgain';
import { Differences } from '../compare/Differences';
import { SIDES, comparedName } from '../compare/words';
import { PostList } from '../posts/PostList';
import { COMPARE_GROUPS, GROUP_COUNT_KEY, type CompareGroup } from '../../shared/postPages';
import { jevWasOff } from '../../shared/verdicts';
import { countWords } from '../../shared/words';
import type { ComparedSelection, Comparison } from '../../shared/compare';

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
        if (!cancelled) setError(loadFailure(err));
      });
    return () => {
      cancelled = true;
    };
  }, [a, b]);
  if (error) return <Callout tone="bad">{error}</Callout>;
  if (!comparison) return <Spinner />;
  return <CompareView key={`${comparison.first.id}/${comparison.second.id}`} comparison={comparison} />;
}

/** How many posts have no answer, when that is all that is missing; 0 otherwise. */
const quiet = (s: ComparedSelection): number => (s.stages && quietGap({ ...s, stages: s.stages }) ? s.stages.withoutAnswer : 0);

/** Which of the two asked nothing itself, and what it was made from. */
function withoutCriteriaWords(c: Comparison): string {
  const [first, second] = [c.first, c.second].map((s) =>
    !hasNoCriteria(s.snapshot) ? null : combinationOf(s.snapshot) ? 'combined from two others' : changesOf(s.snapshot) ? 'made from a comparison of two collections' : 'chosen from findings',
  );
  if (first && first === second) return `Both selections were ${first}`;
  if (first && second) return `The ${SIDES[0]} selection was ${first} and the ${SIDES[1]} was ${second}`;
  return first ? `The ${SIDES[0]} selection was ${first}` : `The ${SIDES[1]} selection was ${second}`;
}

export function CompareView({ comparison: c }: { comparison: Comparison }) {
  // One chosen from findings (#113), combined (#160) or made of a comparison (#163) has only its posts to compare.
  const chosen = [c.first, c.second].filter((s) => hasNoCriteria(s.snapshot));
  // The cards at the top say which is which, with its date; below them the short name is enough.
  const names: [string, string] = [selectionName(c.first), selectionName(c.second)];
  const related = sourceSelectionId(c.second.snapshot) === c.first.id || sourceSelectionId(c.first.snapshot) === c.second.id;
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
  const sides = [
    { side: SIDES[0], name: names[0], selection: c.first },
    { side: SIDES[1], name: names[1], selection: c.second },
  ];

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
          {chosen.length > 0
            ? 'Both are of the same collection. This page shows which of its posts are in each.'
            : 'Both filtered the same posts. This page shows which posts each kept, and what they were asked.'}
        </p>
      </header>

      <Card>
        <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
          {sides.map(({ side, selection }) => (
            <div key={side} className="min-w-0 rounded-md border border-rule px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <Pill>{side}</Pill>
                {quiet(selection) ? <Pill>{countWords(quiet(selection), 'without an answer', 'without an answer')}</Pill> : null}
              </div>
              <a className="mt-1 block text-[13.5px] font-medium break-words text-ink hover:text-accent" dir="auto" href={`#/selection/${selection.id}`}>
                {comparedName(selection)}
              </a>
              {quiet(selection) ? (
                <p className="text-[12.5px] text-muted">
                  <AskAgain selectionId={selection.id} />
                </p>
              ) : null}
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
          {c.first.status !== 'being_made' && c.second.status !== 'being_made' ? (
            <a
              className="ms-2 inline-flex rounded-md border border-rule bg-card px-2.5 py-1.5 text-[13px] font-medium text-ink hover:bg-[#f3f0e9]"
              href={`#/combine/${c.first.id}/${c.second.id}`}
            >
              Combine the two
            </a>
          ) : null}
        </div>
      </Card>

      <GroupsCard
        groups={c.groups}
        names={names}
        combine={c.first.status !== 'being_made' && c.second.status !== 'being_made' ? [c.first.id, c.second.id] : undefined}
        differencesBelow={chosen.length === 0}
        onShow={show}
      />

      {chosen.length > 0 ? (
        <Callout tone="accent">
          {withoutCriteriaWords(c)}, so there are no criteria or thresholds to compare.
        </Callout>
      ) : null}

      {sides.map(({ side, name, selection }) => (
        <React.Fragment key={side}>
          {selection.status !== 'finished' && !quiet(selection) ? (
            <Callout tone="warn" title={`The ${side} selection is ${PART_STATE_WORDS[selection.status]}`}>
              {selection.status === 'being_made'
                ? 'The filtering is still running, and the numbers are those of the moment you opened this page. Posts it didn’t judge are without an answer, not dropped.'
                : selection.stages?.withoutAnswer === 0
                  ? 'The walk or the filtering ended early, but every post read was judged.'
                  : 'Not every post was judged, because the filtering ended early or a request to Jev failed. Posts it didn’t judge are without an answer, not dropped.'}
              {selection.status === 'incomplete' && selection.stages?.withoutAnswer !== 0 ? (
                <>
                  {' '}
                  <AskAgain selectionId={selection.id} /> makes a new selection with answers for them.
                </>
              ) : null}
            </Callout>
          ) : null}
          {jevWasOff(selection.snapshot) ? (
            <Callout tone="warn" title={`Jev was off for the ${side} selection`}>
              Every post that passed the prefilter was kept without being judged, so its scores of 1.00 say nothing.
            </Callout>
          ) : null}
        </React.Fragment>
      ))}

      {chosen.length === 0 ? <Differences fields={c.fields} related={related} /> : null}
      <div ref={list} className="scroll-mt-16">
        <PostList
          key={shown.times}
          scope={{ compare: [c.first.id, c.second.id] }}
          names={names}
          initialFilter={{ group: shown.group }}
          title="Posts and both verdicts"
          subtitle={`${chosen.length === 2 ? '' : 'The two numbers after “jev” are relevance and signal (how much substance a post has), each from 0 to 1. '}Change the group, channel or reason below.`}
        />
      </div>
    </div>
  );
}
