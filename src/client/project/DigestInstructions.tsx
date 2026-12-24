// A project's instructions for its digest (#112): the editable text, what the app adds to it whatever
// it says, and the difference from the original.

import React, { useState } from 'react';
import { Button, Card, CardHeader, Textarea } from '../ui';
import { OriginalAndYours, PromptText } from '../prompts/OriginalAndYours';
import { DIGEST_LENGTHS, DIGEST_LENGTH_IDS, MAX_DIGEST_INSTRUCTIONS, lengthWords, type DigestPromptView } from '../../shared/digestLength';

const Fixed = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section>
    <h4 className="text-[13px] font-semibold text-ink">{title}</h4>
    <div className="mt-1">{children}</div>
  </section>
);

export function DigestInstructions({
  view,
  saving,
  onSave,
}: {
  view: DigestPromptView;
  saving: boolean;
  /** Undefined takes the project's own text away: the original is used, as it is then. */
  onSave: (instructions: string | undefined) => void;
}) {
  const own = view.own !== null;
  const [text, setText] = useState(view.own ?? view.original);
  return (
    <Card className="lg:col-span-2">
      <CardHeader title="Digest instructions" subtitle={own ? 'This project’s own. For its next digest.' : 'The app’s. Change them for this project’s digests.'} />
      <div className="space-y-3 p-5">
        <Textarea
          aria-label="Instructions for the digest"
          dir="auto"
          rows={8}
          maxLength={MAX_DIGEST_INSTRUCTIONS}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" loading={saving} disabled={text === (view.own ?? view.original)} onClick={() => onSave(text)}>
            Save
          </Button>
          {own ? (
            <Button size="sm" variant="ghost" onClick={() => onSave(undefined)}>
              Back to the original
            </Button>
          ) : null}
        </div>
        {own ? (
          <details>
            <summary className="cursor-pointer text-[13px] font-medium text-accent">Difference from the original</summary>
            <OriginalAndYours className="mt-2" original={view.original} yours={view.own!} />
          </details>
        ) : null}
        <details>
          <summary className="cursor-pointer text-[13px] font-medium text-accent">What the app adds, whatever you write</summary>
          <div className="mt-2 space-y-3">
            <Fixed title="Citing posts and staying with them">
              <PromptText>{view.fixed.citing}</PromptText>
            </Fixed>
            <Fixed title="Length, chosen when a digest is started">
              <ul className="text-[13px] text-ink">
                {DIGEST_LENGTH_IDS.map((id) => (
                  <li key={id}>
                    {DIGEST_LENGTHS[id].label}: {lengthWords(id)}, at most {DIGEST_LENGTHS[id].notable} notable posts
                  </li>
                ))}
              </ul>
            </Fixed>
            <Fixed title="The form of the answer">
              <PromptText>{view.fixed.form}</PromptText>
            </Fixed>
          </div>
        </details>
      </div>
    </Card>
  );
}
