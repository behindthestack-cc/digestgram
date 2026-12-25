// What the two selections asked differently. What differs first; what is the same is one click away.

import React from 'react';
import { Card, CardHeader } from '../ui';
import { SnapshotValue } from '../SnapshotValue';
import { fieldWords } from '../snapshotFields';
import { SIDES } from './words';
import type { FieldComparison } from '../../shared/snapshotCompare';

const knownToNeither = (f: FieldComparison): boolean => SIDES.every((side) => f[side].origin === 'unknown');

export function Differences({ fields, related }: { fields: FieldComparison[]; related: boolean }) {
  const of = (status: FieldComparison['status']) => fields.filter((f) => f.status === status);
  const different = of('different');
  // What neither side knows: between a selection and the one made from it, it is the same by origin.
  const unknowns = of('unknown').filter((f) => !(related && knownToNeither(f)));
  const same = of('same');
  const missingIn = SIDES.filter((side) => unknowns.some((f) => f[side].origin === 'unknown' && !knownToNeither(f)));
  // Below a real difference they are folded; alone they are all the page can say, so they stand open.
  const open = different.length === 0 ? unknowns.filter((f) => !knownToNeither(f)) : [];
  const folded = unknowns.filter((f) => !open.includes(f));
  return (
    <Card>
      <CardHeader title="What differs" subtitle="What each selection asked of the posts, as it was kept when it was made." />
      {fields.length === 0 ? (
        <p className="px-5 py-5 text-[13px] text-muted">unknown: nothing was kept about how either selection was made.</p>
      ) : different.length === 0 && unknowns.length === 0 ? (
        <p className="px-5 py-4 text-[13.5px] text-ink">
          Nothing differs. Any difference in the posts comes from Jev’s answers, which can change near a threshold.
        </p>
      ) : open.length > 0 ? (
        <p className="border-b border-rule px-5 py-4 text-[13.5px] text-ink">
          {missingIn.length === 1
            ? `The ${missingIn[0]} selection didn’t record these`
            : missingIn.length === 2
              ? 'Each selection has values here that the other didn’t record'
              : 'These weren’t recorded, only worked out later'}
          , so this page can’t say for sure what differs.
        </p>
      ) : different.length === 0 ? (
        <p className="px-5 py-4 text-[13.5px] text-ink">Nothing that is known differs.</p>
      ) : null}
      <div className="divide-y divide-rule">
        {[...different, ...open].map((f) => (
          <FieldRow key={f.key} field={f} />
        ))}
      </div>
      {folded.length > 0 ? <NotKnown fields={folded} /> : null}
      {same.length > 0 ? (
        <details className="border-t border-rule px-5 py-3">
          <summary className="cursor-pointer text-[13px] font-medium text-accent">The same in both ({same.length})</summary>
          <dl className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {same.map((f) => {
              const { label, format } = fieldWords(f.key);
              return (
                <div key={f.key} className="min-w-0">
                  <dt className="text-[11.5px] font-medium tracking-wide text-muted uppercase">{label}</dt>
                  <dd className="mt-0.5 text-[13.5px] break-words text-ink">
                    {f.first.origin === f.second.origin ? (
                      <SnapshotValue value={f.first} format={format} />
                    ) : (
                      // The same value, but known in different ways, so each side says how.
                      SIDES.map((side) => (
                        <div key={side}>
                          {side}: <SnapshotValue value={f[side]} format={format} />
                        </div>
                      ))
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        </details>
      ) : null}
    </Card>
  );
}

function FieldRow({ field }: { field: FieldComparison }) {
  const { label, help, format } = fieldWords(field.key);
  return (
    <div className="px-5 py-3">
      <p className="text-[13.5px] font-semibold text-ink">{label}</p>
      {help ? <p className="text-[12px] leading-snug text-muted">{help}</p> : null}
      <dl className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {SIDES.map((side) => (
          <div key={side} className="min-w-0 rounded-md border border-rule px-3 py-2">
            <dt className="text-[12px] leading-snug text-muted">{side === 'first' ? 'First' : 'Second'}</dt>
            <dd className="mt-0.5 text-[13.5px] break-words text-ink">
              <SnapshotValue value={field[side]} format={format} />
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** What one side, or neither, has a value for, in a line each. */
function NotKnown({ fields }: { fields: FieldComparison[] }) {
  const lines = [
    ...SIDES.map((side) => {
      const other = side === 'first' ? 'second' : 'first';
      return { side, other, of: fields.filter((f) => f[side].origin === 'unknown' && f[other].origin !== 'unknown') };
    }),
    { side: 'either', other: null, of: fields.filter(knownToNeither) },
  ].filter((l) => l.of.length > 0);
  return (
    <details className="border-t border-rule px-5 py-3">
      <summary className="cursor-pointer text-[13px] font-medium text-accent">What isn’t known ({fields.length})</summary>
      <p className="mt-2 text-[12.5px] text-muted">Selections from older versions didn’t keep every value, so nobody can say whether these differ.</p>
      {lines.map(({ side, other, of }) => (
        <p key={side} className="mt-1.5 text-[13px] break-words text-ink">
          Not known for {side === 'either' ? 'either' : `the ${side}`}:{' '}
          {of.map((f, i) => {
            const { label, format } = fieldWords(f.key);
            return (
              <React.Fragment key={f.key}>
                {i > 0 ? ', ' : ''}
                {label.toLowerCase()}
                {other ? (
                  <>
                    {' '}
                    ({other}: <SnapshotValue value={f[other as 'first' | 'second']} format={format} />)
                  </>
                ) : null}
              </React.Fragment>
            );
          })}
        </p>
      ))}
    </details>
  );
}
