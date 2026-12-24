// A prompt's page: what a saved copy changed, the form that changes it, and where it was used.

import React, { useState } from 'react';
import { api } from '../api';
import { Button, Callout, Card, CardHeader, formatDateTime, formatNumber } from '../ui';
import { autoLanguage } from '../questions/draft';
import { SaveAsPrompt } from '../questions/SaveAsPrompt';
import { LANGUAGES, isLanguageCode } from '../../shared/languages';
import { UNCLEAR, type Column } from '../../shared/questions';
import type { PromptDifference, PromptEntry, PromptPage } from '../../shared/prompts';
import { PromptEditor } from './PromptEditor';
import { forgetPromptDraft } from './promptDraft';

const LABELS: Record<PromptDifference['key'], string> = {
  question: 'Question',
  columns: 'Columns',
  language: 'Language',
  readerInstructions: 'Readers’ instructions',
  reconcilerInstructions: 'Reconciler’s instructions',
  readerModel: 'Readers’ model',
  reconcilerModel: 'Reconciler’s model',
  partChars: 'Part size',
};

const columnLine = (c: Column): string => {
  const values = c.values.filter((v) => v !== UNCLEAR);
  return `${c.name}${values.length > 0 ? ` (${values.join(' / ')})` : ''}${c.description ? `: ${c.description}` : ''}`;
};

function shown(key: PromptDifference['key'], value: unknown, suppliedQuestion: boolean): string {
  if (key === 'columns') return (value as Column[]).map(columnLine).join('\n') || 'none';
  if (key === 'language') {
    const code = String(value);
    return isLanguageCode(code) ? LANGUAGES[code].label : code === 'auto' ? autoLanguage(suppliedQuestion) : 'The project’s';
  }
  if (key === 'partChars') return `${formatNumber(value as number)} characters`;
  return String(value);
}

function Text({ children }: { children: string }) {
  return (
    <p dir="auto" className="max-h-64 overflow-y-auto text-[13px] break-words whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">
      {children}
    </p>
  );
}

function Changes({ prompt, differences, onOriginal }: { prompt: PromptEntry; differences: PromptDifference[]; onOriginal: () => void }) {
  const from = prompt.copiedFrom!;
  return (
    <Card>
      <CardHeader title={`Changed from “${from.name}”`} />
      <div className="space-y-4 p-5">
        {from.improved ? (
          <Callout tone="warn">“{from.name}” was improved since you copied it. The differences below are to its current wording.</Callout>
        ) : null}
        {differences.length === 0 ? <p className="text-[13px] text-muted">Your copy is the same as the current original.</p> : null}
        {differences.map((d) => (
          <section key={d.key}>
            <h3 className="text-[13px] font-semibold text-ink">{LABELS[d.key]}</h3>
            <div className="mt-1 grid gap-2 sm:grid-cols-2">
              {(['original', 'yours'] as const).map((side) => (
                <div key={side} className="rounded-md border border-rule p-2.5">
                  <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">{side === 'original' ? 'Original' : 'Yours'}</p>
                  <Text>{shown(d.key, d[side], !differences.some((o) => o.key === 'question'))}</Text>
                </div>
              ))}
            </div>
          </section>
        ))}
        {differences.length > 0 || from.improved ? (
          <div className="space-y-1">
            <Button type="button" size="sm" onClick={onOriginal}>
              Back to the original
            </Button>
            <p className="text-[12px] text-muted">Replaces your changes with the original as it is now. The name stays.</p>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

/** A supplied prompt, which is only read. */
function Supplied({ prompt }: { prompt: PromptEntry }) {
  const { question, columns, instructions } = prompt.values;
  return (
    <Card className="space-y-4 p-5">
      <section>
        <h3 className="text-[13px] font-semibold text-ink">Question</h3>
        <Text>{question}</Text>
      </section>
      <section>
        <h3 className="text-[13px] font-semibold text-ink">Columns</h3>
        <ul className="mt-1 space-y-1">
          {columns.map((c) => (
            <li key={c.name} className="text-[13px] break-words text-ink">
              {columnLine(c)}
            </li>
          ))}
        </ul>
      </section>
      <details>
        <summary className="cursor-pointer text-[13px] font-medium text-accent">Instructions</summary>
        <div className="mt-2 space-y-3">
          <section>
            <h3 className="text-[13px] font-semibold text-ink">{LABELS.readerInstructions}</h3>
            <Text>{instructions?.reader ?? ''}</Text>
          </section>
          <section>
            <h3 className="text-[13px] font-semibold text-ink">{LABELS.reconcilerInstructions}</h3>
            <Text>{instructions?.reconciler ?? ''}</Text>
          </section>
        </div>
      </details>
    </Card>
  );
}

export function PromptDetail({ page, onChanged, onDeleted }: { page: PromptPage; onChanged: () => Promise<void> | void; onDeleted: () => void }) {
  const { prompt, differences, uses } = page;
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const run = async (what: () => Promise<unknown>, then: () => void) => {
    setError(null);
    try {
      await what();
      then();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <div className="max-w-2xl space-y-5">
      <header>
        <p className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">
          <a className="hover:text-accent" href="#/prompts">
            Prompts
          </a>{' '}
          · {prompt.kind === 'supplied' ? `comes with the app, wording ${prompt.wording}` : 'saved'}
        </p>
        <h1 dir="auto" className="mt-0.5 text-[22px] font-semibold tracking-tight break-words text-ink [overflow-wrap:anywhere]">
          {prompt.name}
        </h1>
        {prompt.description ? <p className="mt-1 text-[13px] text-muted">{prompt.description}</p> : null}
        <p className="mt-1 text-[12.5px] text-muted">To ask it, open a selection and choose it at the top of “Ask a question”.</p>
      </header>
      {error ? <Callout tone="bad">{error}</Callout> : null}
      {prompt.copiedFrom ? (
        <Changes
          prompt={prompt}
          differences={differences}
          // The form is made again only with the page's new values.
          onOriginal={() =>
            void run(
              async () => {
                await api.promptToOriginal(prompt.id);
                forgetPromptDraft(prompt.id);
                await onChanged();
              },
              () => setVersion((v) => v + 1),
            )
          }
        />
      ) : null}
      {prompt.kind === 'supplied' ? <Supplied prompt={prompt} /> : <PromptEditor key={version} page={page} onSaved={onChanged} />}
      <div className="space-y-3">
        <SaveAsPrompt
          label={prompt.kind === 'supplied' ? 'Make a copy to change' : 'Copy'}
          initialName={`${prompt.name} (copy)`}
          what={() => ({ copyOf: prompt.id })}
          onSaved={(copy) => {
            window.location.hash = `#/prompts/${copy.id}`;
          }}
        />
        {prompt.kind === 'saved' ? (
          deleting ? (
            <Callout tone="warn" title="Delete this prompt?">
              <p>The results asked with it stay as they are.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="danger" onClick={() => void run(() => api.deletePrompt(prompt.id), onDeleted)}>
                  Delete
                </Button>
                <Button type="button" size="sm" onClick={() => setDeleting(false)}>
                  Keep it
                </Button>
              </div>
            </Callout>
          ) : (
            <Button type="button" size="sm" variant="danger" onClick={() => setDeleting(true)}>
              Delete
            </Button>
          )
        ) : null}
      </div>
      {uses.length > 0 ? (
        <Card>
          <CardHeader title={`Used in ${formatNumber(uses.length)} ${uses.length === 1 ? 'result' : 'results'}`} />
          <div className="divide-y divide-rule">
            {uses.map((u) => (
              <a key={u.analysisId} href={`#/analysis/${u.analysisId}`} className="block px-5 py-3 hover:bg-[#f7f5ef]">
                <span dir="auto" className="line-clamp-2 text-[13px] break-words text-ink [overflow-wrap:anywhere]">
                  {u.question}
                </span>
                <span className="text-[12px] text-muted">{formatDateTime(u.createdAt)}</span>
              </a>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
