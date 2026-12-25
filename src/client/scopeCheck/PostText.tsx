// A whole post, folded where it is long, in its own direction.

import React from 'react';

const FOLDED = 280;
const TEXT = 'break-words whitespace-pre-wrap text-ink [overflow-wrap:anywhere]';

export function PostText({ text }: { text: string }) {
  if ([...text].length <= FOLDED) {
    return (
      <p dir="auto" className={`text-[13px] ${TEXT}`}>
        {text}
      </p>
    );
  }
  return (
    <details className="group text-[13px]">
      <summary className="cursor-pointer list-none">
        <span dir="auto" className={`block group-open:hidden ${TEXT}`}>
          {[...text].slice(0, FOLDED).join('')}…
        </span>
        <span className="text-accent underline group-open:hidden">Show all</span>
        <span className="hidden text-accent underline group-open:inline">Show less</span>
      </summary>
      <p dir="auto" className={TEXT}>
        {text}
      </p>
    </details>
  );
}
