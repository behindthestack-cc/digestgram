// What the form of a question starts from: nothing, a prompt the app brings along, or a saved one.

import React from 'react';
import { Button, Callout, Field, Select, cx } from '../ui';
import type { PromptEntry } from '../../shared/prompts';

export function PromptChoice({
  prompts,
  chosen,
  earlier,
  changed,
  pending,
  onChoose,
  onReplace,
  onKeep,
}: {
  prompts: PromptEntry[];
  /** The id of the chosen prompt; null for none. */
  chosen: string | null;
  /** The name of the prompt an earlier question was asked from, when the form starts from that one. */
  earlier: string | null;
  /** Whether the form differs from the chosen prompt. */
  changed: boolean;
  /** What would replace typed values, while the form asks; without a name it is the empty form. */
  pending: { name: string | null } | null;
  onChoose: (id: string | null) => void;
  onReplace: () => void;
  onKeep: () => void;
}) {
  const supplied = prompts.filter((p) => p.kind === 'supplied');
  const saved = prompts.filter((p) => p.kind === 'saved');
  const current = prompts.find((p) => p.id === chosen);
  const card = (id: string | null, name: string, description: string | null) => (
    <button
      key={id ?? 'none'}
      type="button"
      aria-pressed={chosen === id && !earlier}
      onClick={() => onChoose(id)}
      className={cx(
        'cursor-pointer rounded-md border p-2.5 text-left',
        chosen === id && !earlier ? 'border-accent bg-accent-soft' : 'border-rule hover:bg-[#f7f5ef]',
      )}
    >
      <span className="block text-[13px] font-medium text-ink">{name}</span>
      {description ? <span className="mt-0.5 block text-[12px] text-muted">{description}</span> : null}
    </button>
  );
  return (
    <div className="space-y-3">
      <div>
        <p className="mb-2 text-[13px] font-medium text-ink">Start from</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {card(null, 'My own question', null)}
          {supplied.map((p) => card(p.id, p.name, p.description))}
        </div>
      </div>
      {saved.length > 0 ? (
        <Field label="Or one of your saved prompts">
          <Select value={current?.kind === 'saved' ? current.id : ''} onChange={(e) => onChoose(e.target.value || null)}>
            <option value="">—</option>
            {saved.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {pending ? (
        <Callout tone="warn" title={pending.name === null ? 'Empty the form?' : `Replace what is in the form with “${pending.name}”?`}>
          <p>What you typed or changed is lost.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="primary" onClick={onReplace}>
              {pending.name === null ? 'Empty it' : 'Replace'}
            </Button>
            <Button type="button" size="sm" onClick={onKeep}>
              Keep mine
            </Button>
          </div>
        </Callout>
      ) : null}
      {earlier ? (
        <p className="text-[12.5px] break-words text-muted [overflow-wrap:anywhere]">
          This starts from a question asked from “<bdi>{earlier}</bdi>”; the result keeps that name.
        </p>
      ) : changed && current ? (
        <p className="text-[12.5px] break-words text-muted [overflow-wrap:anywhere]">
          Changed from “<bdi>{current.name}</bdi>”. The result will say that it is based on it.
        </p>
      ) : null}
    </div>
  );
}
