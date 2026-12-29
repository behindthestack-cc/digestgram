// The planner's suggestion of columns, beside the question. It never overwrites what the user wrote
// without asking, and what it did can be taken back.

import React, { useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { api, paidCost } from '../api';
import { Button } from '../ui';
import type { ColumnDraft } from './ColumnEditor';
import { draftsOf } from './draft';
import { fold } from '../../shared/columnCheck';
import { countWords } from '../../shared/words';
import { MAX_COLUMNS, type Column } from '../../shared/questions';
import { priceWords, spentAnything, type Spent } from '../../shared/subscription';

/** The user's columns and after them those suggested that have a new name, as far as there is room. */
export function withSuggested(columns: ColumnDraft[], suggested: Column[]): ColumnDraft[] {
  const names = new Set(columns.map((c) => fold(c.name)));
  const added = draftsOf(suggested.filter((c) => !names.has(fold(c.name))));
  return [...columns, ...added].slice(0, Math.max(columns.length, MAX_COLUMNS));
}

export function SuggestColumns({
  selectionId,
  question,
  hideOrigin = false,
  subscription,
  columns,
  onChange,
  onBusy,
}: {
  selectionId: string;
  question: string;
  /** The question tells the models nothing of origins (#162). */
  hideOrigin?: boolean;
  /** The chat models are on the Claude subscription. */
  subscription: boolean;
  columns: ColumnDraft[];
  onChange: (columns: ColumnDraft[]) => void;
  /** Told while columns are being suggested. */
  onBusy?: (busy: boolean) => void;
}) {
  const [busy, setBusyState] = useState(false);
  const setBusy = (now: boolean) => {
    setBusyState(now);
    onBusy?.(now);
  };
  const [offer, setOffer] = useState<Column[] | null>(null);
  const [before, setBefore] = useState<ColumnDraft[] | null>(null);
  const [note, setNote] = useState<string | null>(null);

  // The answer comes seconds after the click, and the user may have written columns meanwhile.
  const now = useRef(columns);
  now.current = columns;

  const spent = (what: Spent) => (spentAnything(what) ? ` It cost ${priceWords(what.costUsd, what.subscriptionTokens)}.` : '');
  const take = (next: ColumnDraft[]) => {
    setBefore(columns);
    setOffer(null);
    onChange(next);
  };

  const suggest = async () => {
    setBusy(true);
    setNote(null);
    setOffer(null);
    setBefore(null);
    try {
      const { suggestion } = await api.suggestColumns(selectionId, question, hideOrigin);
      const mine = now.current;
      const written = mine.some((c) => c.name.trim() || c.description.trim() || c.values.trim());
      if (written) setOffer(suggestion.columns);
      else {
        setBefore(mine);
        onChange(draftsOf(suggestion.columns));
      }
      setNote(`${countWords(suggestion.columns.length, 'column', 'columns')} suggested.${spent(suggestion)}`);
    } catch (err) {
      setNote(`${(err as Error).message}${spent(paidCost(err))}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button type="button" size="sm" loading={busy} onClick={() => void suggest()} icon={<Sparkles className="h-3.5 w-3.5" />}>
          Suggest columns
        </Button>
        <span className="min-w-0 text-[12.5px] text-muted">{subscription ? 'It uses your Claude subscription.' : 'Usually for less than a cent.'} It sends your question and the selection’s criteria, no posts.</span>
      </div>
      {note ? (
        <p role="status" className="text-[12.5px] break-words text-ink [overflow-wrap:anywhere]">
          {note}
          {before ? (
            <>
              {' '}
              <button
                type="button"
                className="cursor-pointer text-accent underline"
                onClick={() => {
                  onChange(before);
                  setBefore(null);
                  setNote(null);
                }}
              >
                Back to my columns
              </button>
            </>
          ) : null}
        </p>
      ) : null}
      {offer ? (
        <div className="rounded-md border border-rule bg-[#f7f5ef] px-3 py-2">
          <p className="text-[13px] break-words text-ink">
            {offer.map((c, i) => (
              <React.Fragment key={c.name}>
                {i > 0 ? ' · ' : null}
                <bdi>{c.name}</bdi>
              </React.Fragment>
            ))}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={() => take(withSuggested(columns, offer))}>
              Add to mine
            </Button>
            <Button type="button" size="sm" onClick={() => take(draftsOf(offer))}>
              Replace mine
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setOffer(null)}>
              Keep mine
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
