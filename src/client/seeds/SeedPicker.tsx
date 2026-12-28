// Choosing seed channels: the wizard's seed step and the change on a project's page (#165).

import React, { useState } from 'react';
import { Check, Search, Sparkles, Star, X } from 'lucide-react';
import { api, type SeedCandidate } from '../api';
import { Button, Callout, InfoTip, Input, Pill, SectionTitle, formatNumber } from '../ui';
import { SETTINGS_INFO } from '../settingsCopy';
import { LastPostWords } from '../LastPostWords';
import { isPrivateLink, searchTerm, seedName, usableKeywords } from '../../shared/seeds';
import type { LookupChannel } from '../../shared/planner';
import type { ChannelCandidate } from '../../shared/types';

type Suggestion = ChannelCandidate & Partial<Pick<SeedCandidate, 'recommended' | 'reason' | 'lastPost' | 'silent'>>;

export interface SuggestInput {
  description: string;
  topicStatement: string;
  keywords: string[];
  coverage?: string[];
  channels?: LookupChannel[];
  /** The lookback of the walk: what counts as silent goes by it. */
  lookbackHours: number;
}

export function useSeedPicker(initial: ChannelCandidate[] = []) {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [results, setResults] = useState<ChannelCandidate[]>([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Map<string, ChannelCandidate>>(() => new Map(initial.map((c) => [c.tgId, c])));
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<'suggest' | 'search' | null>(null);

  const toggle = (c: ChannelCandidate) => {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(c.tgId)) next.delete(c.tgId);
      else next.set(c.tgId, c);
      return next;
    });
  };

  /**
   * `select`: take the hubs the planner recommends, as the wizard does. `noKeywords`: what is said where the
   * brief gives the server nothing to suggest from, so that it isn't asked.
   */
  const suggest = async (input: SuggestInput, select: boolean, noKeywords: string) => {
    if (usableKeywords(input.keywords).length === 0 && !input.channels?.length) {
      setSuggestions([]);
      setNote(noKeywords);
      return;
    }
    setNote(null);
    setBusy('suggest');
    try {
      const res = await api.suggestSeeds({ ...input, limit: 24 });
      setSuggestions(res.candidates);
      if (res.candidates.length === 0) {
        setNote('Telegram search found nothing for these keywords. Try the manual search below.');
        return;
      }
      const silent = res.candidates.filter((c) => c.silent).length;
      if (!select) {
        if (silent) setNote(`${silent} of these channels ${silent === 1 ? 'is' : 'are'} silent.`);
        return;
      }
      const passedOver = silent ? ` ${silent} silent channel${silent === 1 ? ' wasn’t' : 's weren’t'} preselected.` : '';
      // The planner returns 4-7 hubs; select all of them, keeping anything already picked.
      const recommended = res.candidates.filter((c) => c.recommended);
      if (recommended.length) {
        setSelected((prev) => new Map([...prev, ...recommended.map((c) => [c.tgId, c] as const)]));
        setNote(`Selected ${recommended.length} suggested hub${recommended.length === 1 ? '' : 's'} — add or remove freely.${passedOver}`);
      } else {
        setNote(`No clear hubs among these results. Pick the seeds yourself or search manually.${passedOver}`);
      }
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPrivateLink(query)) {
      setResults([]);
      setNote('This link leads to a private channel. The app reads public channels only.');
      return;
    }
    const term = searchTerm(query);
    if (term.length < 2) return;
    setBusy('search');
    try {
      const res = await api.searchChannels(term, 20);
      setResults(res.results);
      setNote(res.results.length === 0 ? `No public channels found for “${query}”.` : null);
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return { suggestions, results, query, setQuery, selected, setSelected, note, busy, toggle, suggest, search };
}

export type Picker = ReturnType<typeof useSeedPicker>;

export const SuggestButton = ({ picker, onClick }: { picker: Picker; onClick: () => void }) => (
  <Button size="sm" onClick={onClick} loading={picker.busy === 'suggest'} icon={<Sparkles className="h-3.5 w-3.5" />}>
    Suggest from the brief
  </Button>
);

export const SetupIncomplete = () => (
  <Callout tone="warn" title="Setup is incomplete">
    The interview and the channel search need Telegram and OpenRouter.{' '}
    <a className="text-accent underline" href="#/setup">
      Finish setup
    </a>{' '}
  </Callout>
);

export function SeedChips({ channels, onRemove }: { channels: ChannelCandidate[]; onRemove: (c: ChannelCandidate) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {channels.map((c) => (
        <span key={c.tgId} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-accent bg-accent-soft px-2.5 py-1 text-[12.5px] break-all text-accent">
          <bdi>{seedName(c)}</bdi>
          <button type="button" className="cursor-pointer hover:text-bad" aria-label={`Remove ${seedName(c)}`} onClick={() => onRemove(c)}>
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
    </div>
  );
}

/** The search, what is chosen, and what was suggested and found. */
export function SeedPicker({ picker }: { picker: Picker }) {
  const { selected, suggestions, results, toggle } = picker;
  return (
    <>
      <form onSubmit={picker.search} className="flex gap-2">
        <Input
          value={picker.query}
          onChange={(e) => picker.setQuery(e.target.value)}
          placeholder="Search Telegram for a channel name or topic…"
          aria-label="Search Telegram for a channel"
        />
        <Button type="submit" loading={picker.busy === 'search'} icon={<Search className="h-4 w-4" />}>
          Search
        </Button>
      </form>
      <p className="flex items-start gap-1.5 text-[12.5px] leading-relaxed text-muted">
        <InfoTip text={SETTINGS_INFO.seeds} label="Seed channels" />
        {SETTINGS_INFO.seeds}
      </p>

      {picker.note ? <Callout tone="warn">{picker.note}</Callout> : null}

      {selected.size > 0 ? (
        <div>
          <SectionTitle>Selected ({selected.size})</SectionTitle>
          <SeedChips channels={[...selected.values()]} onRemove={toggle} />
        </div>
      ) : null}

      {suggestions.length > 0 ? <ChannelRows title="Suggested from your keywords" channels={suggestions} selected={selected} onToggle={toggle} /> : null}
      {results.length > 0 ? <ChannelRows title="Search results" channels={results} selected={selected} onToggle={toggle} /> : null}
    </>
  );
}

function ChannelRows({ title, channels, selected, onToggle }: { title: string; channels: Suggestion[]; selected: Map<string, ChannelCandidate>; onToggle: (c: ChannelCandidate) => void }) {
  return (
    <div>
      <SectionTitle>{title}</SectionTitle>
      <div className="grid gap-2">
        {channels.map((c) => (
          <ChannelRow key={c.tgId} channel={c} selected={selected.has(c.tgId)} onToggle={() => onToggle(c)} />
        ))}
      </div>
    </div>
  );
}

function ChannelRow({
  channel,
  selected,
  onToggle,
}: {
  channel: Suggestion;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`flex w-full cursor-pointer items-start gap-3 rounded-md border p-3 text-left transition ${
        selected ? 'border-accent bg-accent-soft/60' : 'border-rule bg-card hover:border-[#cfcabd]'
      }`}
    >
      <span
        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
          selected ? 'border-accent bg-accent text-white' : 'border-rule'
        }`}
      >
        {selected ? <Check className="h-3 w-3" /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 text-[14px] font-medium break-words text-ink">{channel.title}</span>
          {channel.username ? <span className="font-mono text-[12px] text-muted">@{channel.username}</span> : null}
          {channel.verified ? <Pill tone="ok">verified</Pill> : null}
          {channel.recommended ? (
            <Pill tone="accent">
              <Star className="h-3 w-3" /> suggested
            </Pill>
          ) : null}
          {channel.lastPost !== undefined ? <LastPostWords lastPost={channel.lastPost} silent={channel.silent ?? false} /> : null}
        </span>
        {channel.about ? <span className="mt-1 line-clamp-2 block text-[12.5px] text-muted">{channel.about}</span> : null}
        {channel.reason ? <span className="mt-1 block text-[12.5px] text-accent">{channel.reason}</span> : null}
      </span>
      <span className="shrink-0 text-right text-[12px] text-muted tabular-nums">
        {channel.participants ? `${formatNumber(channel.participants)} subs` : ''}
      </span>
    </button>
  );
}
