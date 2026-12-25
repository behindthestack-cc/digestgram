// The two versions of an edited post, with the words that differ marked (#163).

import React, { useMemo } from 'react';
import { changedWords, looksTheSame, type Piece } from '../../shared/wordDiff';

function Version({ label, pieces, mark }: { label: string; pieces: Piece[]; mark: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">{label}</p>
      {pieces.length === 0 ? <p className="mt-1 text-[13px] text-muted italic">No text.</p> : null}
      <p dir="auto" className="mt-1 text-[13.5px] break-words whitespace-pre-line text-ink/90 [overflow-wrap:anywhere]">
        {pieces.map((p, i) =>
          p.changed ? (
            <mark key={i} className={`rounded-sm text-ink ${mark}`}>
              {p.text}
            </mark>
          ) : (
            <React.Fragment key={i}>{p.text}</React.Fragment>
          ),
        )}
      </p>
    </div>
  );
}

export function EditedPost({ before, after }: { before: string; after: string }) {
  const got = useMemo(() => changedWords(before, after), [before, after]);
  return (
    <>
      {looksTheSame(before, after) ? <p className="mt-2 text-[12.5px] text-muted">Only spaces or signs that can’t be seen differ.</p> : null}
      <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-2">
        <Version label="Before" pieces={got.before} mark="bg-bad-soft" />
        <Version label="Now" pieces={got.after} mark="bg-[#f6e7b8]" />
      </div>
    </>
  );
}
