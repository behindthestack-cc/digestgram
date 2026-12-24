// A long text of a prompt, and an original beside what the user made of it: on a prompt's page and for
// a project's digest instructions.

import React from 'react';

export function PromptText({ children }: { children: string }) {
  return (
    <p dir="auto" className="max-h-64 overflow-y-auto text-[13px] break-words whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">
      {children || '(empty)'}
    </p>
  );
}

export function OriginalAndYours({ original, yours, className }: { original: string; yours: string; className: string }) {
  return (
    <div className={`${className} grid gap-2 sm:grid-cols-2`}>
      <Side title="Original" text={original} />
      <Side title="Yours" text={yours} />
    </div>
  );
}

const Side = ({ title, text }: { title: string; text: string }) => (
  <div className="rounded-md border border-rule p-2.5">
    <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">{title}</p>
    <PromptText>{text}</PromptText>
  </div>
);
