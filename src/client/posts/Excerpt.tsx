// A post's text, cut to four lines, with the way to the rest.

import React, { useState } from 'react';

export function Excerpt({ text }: { text: string }) {
  const [whole, setWhole] = useState(false);
  const long = text.length > 300 || text.split('\n').length > 4;
  return (
    <>
      <p dir="auto" className={`mt-1.5 text-[13.5px] break-words whitespace-pre-line text-ink/90 ${long && !whole ? 'line-clamp-4' : ''}`}>
        {text || '(no text)'}
      </p>
      {long ? (
        <button type="button" onClick={() => setWhole((v) => !v)} className="mt-1 cursor-pointer text-[12px] text-accent">
          {whole ? 'show less' : 'show the whole text'}
        </button>
      ) : null}
    </>
  );
}
