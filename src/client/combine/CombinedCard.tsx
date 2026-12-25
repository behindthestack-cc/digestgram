// What a combined selection was made of, as it was recorded: it stays when the two are deleted (#160).

import { fromChangesWords } from '../../shared/changes';
import React from 'react';
import { Card, CardHeader } from '../ui';
import { SnapshotValue } from '../SnapshotValue';
import { formula, holdsSentence, JEV_WAS_OFF, jevWasOffFor, neverHadWords, type CombinationView, type CombinedSideRecord, type SideMadeBy } from '../../shared/combine';
import { countWords } from '../../shared/words';

export function CombinedCard({ combination: c }: { combination: CombinationView }) {
  return (
    <Card>
      <CardHeader title="What was combined" subtitle={holdsSentence(c)} />
      <div className="space-y-4 px-5 py-4 text-[13px]">
        <p className="font-medium break-words text-ink">{formula(c)}</p>
        {c.sides.map((side) => (
          <Side key={side.id} side={side} exists={side.exists} />
        ))}
      </div>
    </Card>
  );
}

function Side({ side, exists }: { side: CombinedSideRecord; exists?: boolean }) {
  return (
    <section className="min-w-0 rounded-md border border-rule px-3 py-2.5 break-words">
      <p className="text-[13.5px] font-medium text-ink">
        <bdi>{side.shortName}</bdi>
      </p>
      <p className="text-muted">
        {exists ? (
          <a className="text-accent underline" href={`#/selection/${side.id}`}>
            <bdi>{side.name}</bdi>
          </a>
        ) : (
          <>
            <bdi>{side.name}</bdi>
            {exists === false ? ' (deleted)' : ''}
          </>
        )}
        , of the collection <bdi>{side.collection.name}</bdi>
      </p>
      <p className="text-muted">
        It kept {countWords(side.kept, 'post')}
        {side.unanswered ? ` and has no answer for ${countWords(side.unanswered, 'post')}` : ''}.
      </p>
      {side.neverHad ? <p className="text-muted">{neverHadWords(side)}</p> : null}
      {side.incomplete ? <p className="text-warn">It was incomplete, so posts may be missing.</p> : null}
      <details className="mt-1">
        <summary className="cursor-pointer font-medium text-accent">How it chose its posts</summary>
        <MadeBy by={side.madeBy} />
      </details>
    </section>
  );
}

function MadeBy({ by }: { by: SideMadeBy }) {
  if (by.kind === 'findings') {
    return (
      <p className="mt-2">
        Chosen from {countWords(by.from.findings, 'finding')} of the question “<bdi>{by.from.question}</bdi>”.
      </p>
    );
  }
  if (by.kind === 'changes') return <p className="mt-2">{fromChangesWords(by.from)}</p>;
  if (by.kind === 'combined') {
    return (
      <div className="mt-2 space-y-2">
        <p>
          It was combined itself: {formula(by.combination)}.
        </p>
        {by.combination.sides.map((s) => (
          <Side key={s.id} side={s} />
        ))}
      </div>
    );
  }
  const list = (items: string[]) => (items.length ? items.map((t, i) => <span key={i} dir="auto" className="block">{t}</span>) : 'none');
  return (
    <dl className="mt-2 space-y-2">
      <Fact label="Topic">
        <SnapshotValue value={by.topicStatement} format={(v) => <span dir="auto">{v}</span>} />
      </Fact>
      <Fact label="Coverage">
        <SnapshotValue value={by.coverage} format={list} />
      </Fact>
      <Fact label="Posts to leave out">
        <SnapshotValue value={by.filterRules} format={list} />
      </Fact>
      {jevWasOffFor(by) ? (
        <p className="text-muted">{JEV_WAS_OFF}</p>
      ) : (
        <>
          <Fact label="Relevance from">
            <SnapshotValue value={by.relevanceThreshold} format={(n) => n.toFixed(2)} />
          </Fact>
          <Fact label="Signal from">
            <SnapshotValue value={by.minSignal} format={(n) => n.toFixed(2)} />
          </Fact>
        </>
      )}
    </dl>
  );
}

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div>
    <dt className="font-medium text-ink">{label}</dt>
    <dd className="text-muted">{children}</dd>
  </div>
);
