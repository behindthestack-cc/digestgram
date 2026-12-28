// The seed channels on a project's page, and changing them (#165). Nothing is saved before "Save".

import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button, Callout, SectionTitle, formatNumber } from '../ui';
import { SeedPicker, SetupIncomplete, SuggestButton, useSeedPicker } from './SeedPicker';
import { seedName, type Seed } from '../../shared/seeds';
import type { WalkTopic } from '../../shared/walkTopic';

/** The most channels of earlier collections that are offered at once. */
const EARLIER_SHOWN = 20;

interface EditorProps {
  saved: Seed[];
  /** The channels that earlier collections of the project began with. */
  earlier: Seed[];
  ready: boolean;
  hasWalkTopic: boolean;
  description: string;
  /** What channels are suggested for. */
  topic: WalkTopic;
  keywords: string[];
  /** The project's lookback: which suggested channels count as silent goes by it. */
  lookbackHours: number;
  saving: boolean;
  error: string | null;
  onSave: (seeds: Seed[]) => void;
  onCancel: () => void;
}

export function SeedEditor({ saved, earlier, ready, hasWalkTopic, description, topic, keywords, lookbackHours, saving, error, onSave, onCancel }: EditorProps) {
  const picker = useSeedPicker(saved.map((s) => ({ ...s, verified: false })));
  const chosen = [...picker.selected.values()].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants }));
  const offered = earlier.filter((s) => !picker.selected.has(s.tgId)).slice(0, EARLIER_SHOWN);
  const suggest = () =>
    void picker.suggest(
      { description, topicStatement: topic.topicStatement || description, keywords, coverage: topic.coverage, lookbackHours },
      false,
      'The brief has no keywords yet. Add some to the brief, or search by hand below.',
    );

  return (
    <div className="space-y-3 rounded-md border border-rule p-3">
      <div className="space-y-1 text-[12.5px] leading-relaxed text-ink">
        <p>“Run now” and new collections start from these channels.</p>
        <p className="text-muted">
          Collections, digests and answers already there stay as they are, and a refresh of a collection uses the channels it began with.{' '}
          {hasWalkTopic ? 'The brief and the walk topic stay as they are too: look them over if they were written for other' : 'The brief stays as it is too: look it over if it was written for other'}{' '}
          channels. To study two sides: collect one, change the seed channels, collect the other, then merge them.
        </p>
      </div>
      {!ready ? <SetupIncomplete /> : null}
      <SuggestButton picker={picker} onClick={suggest} />
      <SeedPicker picker={picker} />
      {offered.length > 0 ? (
        <div>
          <SectionTitle>From earlier collections</SectionTitle>
          <div className="flex flex-wrap gap-1.5">
            {offered.map((s) => (
              <Button key={s.tgId} size="sm" variant="ghost" className="max-w-full" onClick={() => picker.toggle({ ...s, verified: false })} icon={<Plus className="h-3.5 w-3.5" />}>
                <span className="break-all whitespace-normal">
                  Add <bdi>{seedName(s)}</bdi>
                </span>
              </Button>
            ))}
          </div>
        </div>
      ) : null}
      {error ? <Callout tone="bad">{error}</Callout> : null}
      {chosen.length === 0 ? <p className="text-[12.5px] text-muted">At least one seed channel is needed.</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" size="sm" loading={saving} disabled={chosen.length === 0} onClick={() => onSave(chosen)}>
          Save seed channels
        </Button>
        <Button size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

export function ProjectSeeds({
  save,
  ...editor
}: Omit<EditorProps, 'saving' | 'error' | 'onSave' | 'onCancel'> & { /** Why it couldn't be saved; null when it was. */ save: (seeds: Seed[]) => Promise<string | null> }) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setEditing(false);
    setError(null);
  };
  const onSave = async (seeds: Seed[]) => {
    setSaving(true);
    const why = await save(seeds);
    setSaving(false);
    if (why) setError(why);
    else close();
  };

  return (
    <div className="min-w-0">
      <SectionTitle>Seed channels ({editor.saved.length})</SectionTitle>
      {editing ? (
        <SeedEditor {...editor} saving={saving} error={error} onSave={(s) => void onSave(s)} onCancel={close} />
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            {editor.saved.map((s) => (
              <a
                key={s.tgId}
                href={s.username ? `https://t.me/${s.username}` : undefined}
                target="_blank"
                rel="noreferrer"
                className="rounded border border-rule bg-[#f7f5ef] px-2 py-1 text-[12.5px] break-all text-ink hover:border-accent"
              >
                <bdi>{seedName(s)}</bdi>
                {s.participants ? <span className="ml-1.5 text-muted">{formatNumber(s.participants)}</span> : null}
              </a>
            ))}
          </div>
          <button type="button" onClick={() => setEditing(true)} className="mt-2 cursor-pointer text-[13px] font-medium text-accent">
            Change seed channels
          </button>
        </>
      )}
    </div>
  );
}
