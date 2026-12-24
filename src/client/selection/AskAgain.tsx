// The way to ask Jev again about the posts of a selection that have no answer.

import React from 'react';

export function AskAgain({ selectionId }: { selectionId: string }) {
  return (
    <a className="text-accent underline" href={`#/selection/${selectionId}/new/ask-again`}>
      Ask again
    </a>
  );
}
