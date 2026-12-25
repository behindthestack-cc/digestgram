// Whether the models are told where each post came from (#162).

import React from 'react';

export function OriginChoice({ names, hidden, onChange }: { names: string[]; hidden: boolean; onChange: (hidden: boolean) => void }) {
  return (
    <div>
      <label className="flex cursor-pointer items-start gap-2 text-[13px] text-ink">
        <input type="checkbox" className="mt-1 cursor-pointer" checked={hidden} onChange={(e) => onChange(e.target.checked)} />
        <span className="min-w-0 break-words">
          Don’t tell the models the origins ({names.map((name, i) => (
            <React.Fragment key={i}>
              {i > 0 ? ', ' : null}
              <bdi>{name}</bdi>
            </React.Fragment>
          ))})
        </span>
      </label>
      <p className="mt-1 text-[12.5px] text-muted">
        Without this, each post is sent with its origin, and the answer can compare them. With it, no request names or counts the origins; you still
        see them beside the answer. Channel names are still sent, so a model may still know which side a post is from.
      </p>
    </div>
  );
}
