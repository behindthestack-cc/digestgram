// The list of prompts: the name, what it asks and how often it was used. Changing, copying and
// deleting are on a prompt's own page.

import React from 'react';
import { Card, CardHeader } from '../ui';
import { countWords } from '../../shared/words';
import type { ListedPrompt } from '../../shared/prompts';
import type { SuppliedDigest } from '../../shared/digestLength';

function Rows({ prompts }: { prompts: ListedPrompt[] }) {
  return (
    <div className="divide-y divide-rule">
      {prompts.map((p) => (
        <a key={p.id} href={`#/prompts/${p.id}`} className="block px-5 py-3 hover:bg-[#f7f5ef]">
          <span className="block text-[13.5px] font-medium break-words text-ink [overflow-wrap:anywhere]" dir="auto">
            {p.name}
          </span>
          <span className="line-clamp-2 text-[12.5px] break-words text-muted [overflow-wrap:anywhere]" dir="auto">
            {p.description ?? p.values.question}
          </span>
          {p.uses > 0 || p.copiedFrom ? (
            <span className="mt-0.5 block text-[12px] text-muted">
              {p.copiedFrom ? `Copy of “${p.copiedFrom.name}”${p.copiedFrom.improved ? ', which was improved since' : ''}` : ''}
              {p.copiedFrom && p.uses > 0 ? ' · ' : ''}
              {p.uses > 0 ? `used in ${countWords(p.uses, 'result')}` : ''}
            </span>
          ) : null}
        </a>
      ))}
    </div>
  );
}

/** The digest comes with the app too: it is started from a selection, and each project words its own. */
function DigestEntry({ digest }: { digest: SuppliedDigest }) {
  return (
    <a href="#/projects" className="block border-b border-rule px-5 py-3 hover:bg-[#f7f5ef]">
      <span className="block text-[13.5px] font-medium text-ink">{digest.name}</span>
      <span className="block text-[12.5px] break-words text-muted">{digest.description}</span>
      <span className="mt-0.5 block text-[12px] text-muted">
        Wording {digest.wording}. To start one, open a selection and choose “Write digest”; its instructions are on the project’s page.
      </span>
    </a>
  );
}

export function PromptList({ prompts, digest }: { prompts: ListedPrompt[]; digest?: SuppliedDigest }) {
  const supplied = prompts.filter((p) => p.kind === 'supplied');
  const saved = prompts.filter((p) => p.kind === 'saved');
  return (
    <div className="max-w-2xl space-y-5">
      <header>
        <h1 className="text-[22px] font-semibold tracking-tight text-ink">Prompts</h1>
        <p className="mt-1 text-[13px] text-muted">Questions to ask again, of any selection in any project.</p>
      </header>
      <Card>
        <CardHeader title="Your saved prompts" />
        {saved.length > 0 ? (
          <Rows prompts={saved} />
        ) : (
          <p className="px-5 py-4 text-[13px] text-muted">None yet. Save one from the form of a question or from a result.</p>
        )}
      </Card>
      <Card>
        <CardHeader title="Come with the app" subtitle="Improved with the app. To change one, make a copy." />
        {digest ? <DigestEntry digest={digest} /> : null}
        <Rows prompts={supplied} />
      </Card>
    </div>
  );
}
