// The search words of a check on its details page (#146): what each found, which are suggested and
// which the user's own, and a field to change them.

import React, { useEffect, useState } from 'react';
import { Button, Card, CardHeader, formatNumber, GrowingTextarea } from '../ui';
import { countWords } from '../../shared/words';
import type { ScopeCheckView } from '../../shared/scopeCheck';
import { BY_HAND_TOO } from '../../shared/scopeCheckWords';
import { MAX_MATCHES } from '../../shared/scopeSearch';
import { scopeApi } from './api';
import { costWords } from './words';

const PAUSE = 500;
const lines = (text: string): string[] => text.split('\n').map((l) => l.trim()).filter(Boolean);

export function SearchWords({ check, busy, onStart }: { check: ScopeCheckView; busy: boolean; onStart: (body: { words: string[]; commonToo: string[] }) => void }) {
  const search = check.search;
  const had = search?.words.map((w) => w.word).join('\n') ?? '';
  const [text, setText] = useState(had);
  const [cost, setCost] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const words = lines(text);
  const changed = words.join('\n') !== had;
  const commonToo = search?.commonToo ?? [];
  useEffect(() => {
    setCost(null);
    setProblem(null);
    if (!changed) return;
    let over = false;
    const timer = setTimeout(() => {
      scopeApi.estimate(check.selectionId, { question: check.question, columns: check.columns, postQuestion: check.postQuestion, words, commonToo }).then(
        (r) => !over && setCost(r.estimate.costUsd === 0 ? 'nothing new to pay for' : costWords(r.estimate)),
        // Such as a word that is too long.
        (err: Error) => !over && (setCost('cost unknown'), setProblem(err.message)),
      );
    }, PAUSE);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [text]);
  if (!search) return null;
  const known = check.measurement.leftOut.known ?? 0;
  const done = check.status !== 'running';
  return (
    <Card>
      <CardHeader title="Search words" subtitle={`A random sample can miss a rare subject. These words are searched in all posts, and up to ${MAX_MATCHES} more left-out posts that hold one are asked.`} />
      <div className="space-y-3 p-5">
        {search.note ? <p className="text-[13px] text-ink">{search.note}</p> : null}
        {search.words.length > 0 ? (
          <>
            <ul className="divide-y divide-rule rounded-lg border border-rule bg-card">
              {search.words.map((w) => (
                <li key={w.word} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-2 text-[13px]">
                  <bdi className="font-medium break-all text-ink">{w.word}</bdi>
                  <span className="text-[12px] text-muted">{w.suggested ? 'suggested' : 'yours'}</span>
                  <span className="text-[12px] text-muted">
                    {formatNumber(w.selected)} selected · {formatNumber(w.leftOut)} left out · {formatNumber(w.dropped)} dropped
                  </span>
                  {w.tooCommon ? (
                    <span className="flex flex-wrap items-center gap-2 text-[12px] text-warn">
                      Too common, not asked
                      <Button size="sm" loading={busy} onClick={() => onStart({ words: words.includes(w.word) ? words : [...words, w.word], commonToo: [...commonToo, w.word] })}>
                        Search it anyway
                      </Button>
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
            <p className="text-[12.5px] text-muted">
              {search.found > 0 && check.status === 'done'
                ? `${countWords(search.found, 'left-out post holds', 'left-out posts hold')} a word; Jev read ${formatNumber(search.answered)} of them. In all, ${check.measurement.judged ? BY_HAND_TOO : 'the models say that'} ${countWords(known, 'left-out post matches', 'left-out posts match')}. `
                : ''}
              “Dropped” posts were removed before Jev, by the rules for short posts, advertising and the like; they are counted and not asked.
            </p>
          </>
        ) : null}
        {done ? (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              onStart({ words, commonToo });
            }}
          >
            <label className="block text-[13px] font-medium text-ink">
              Your words, one word or part of a word on each line
              <GrowingTextarea dir="auto" className="mt-1 font-normal" value={text} onChange={(e) => setText(e.target.value)} />
            </label>
            <p className="text-[12.5px] text-muted">Add names in every script they are written in, and local expressions. Only matches nobody asked about yet are asked.</p>
            {changed ? (
              <Button type="submit" className="max-w-full text-left whitespace-normal!" loading={busy}>
                Check with these words · {cost ?? 'working out the cost…'}
              </Button>
            ) : null}
            {problem ? <p className="text-[12.5px] text-warn">{problem}</p> : null}
          </form>
        ) : null}
      </div>
    </Card>
  );
}
