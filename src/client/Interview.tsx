import React from 'react';
import { ArrowRight, RotateCcw, Sparkles } from 'lucide-react';
import { Button, Callout, Card, CardHeader, Field, Input, Pill, SectionTitle, Textarea, formatNumber, formatUsd } from './ui';
import { LANGUAGES } from '../shared/languages';
import { chooseOption, doesntMatter, initialDraft, setOwnAnswer, type AnswerDraft } from '../shared/interviewAnswers';
import type { InterviewSummary, LookupResult, RoundQuestion, RoundRecord } from '../shared/planner';
import type { QuestionTarget } from '../shared/types';

/** The language question's options are table codes: show each with its name. */
function optionLabel(target: QuestionTarget | undefined, option: string): string {
  return target === 'settings.language' && Object.hasOwn(LANGUAGES, option) ? LANGUAGES[option as keyof typeof LANGUAGES].label : option;
}

const GOOD_ENOUGH = 'Good enough, build the brief';

// ---------------------------------------------------------------- lookup panel

/** "What I looked up", with the running "Planner spend". */
export function LookupPanel({ lookup, spendUsd }: { lookup: LookupResult; spendUsd: number }) {
  return (
    <Card>
      <CardHeader
        title="What I looked up"
        subtitle={
          <>
            {lookup.sources.length} source{lookup.sources.length === 1 ? '' : 's'} · {lookup.channels.length} channel
            {lookup.channels.length === 1 ? '' : 's'} read · {lookup.searchCount} search{lookup.searchCount === 1 ? '' : 'es'} ·
            lookup cost {formatUsd(lookup.costUsd)}
          </>
        }
        action={<Pill tone="accent">Planner spend {formatUsd(spendUsd)}</Pill>}
      />
      <div className="space-y-4 p-5">
        {lookup.warnings.map((w) => (
          <Callout key={w} tone="warn">
            {w}
          </Callout>
        ))}
        {lookup.sources.length > 0 ? (
          <div>
            <SectionTitle>Sources</SectionTitle>
            <ul className="space-y-1 text-[13px]">
              {lookup.sources.map((s) => (
                <li key={s.url}>
                  <a className="text-accent underline" href={s.url} target="_blank" rel="noreferrer">
                    {s.title || s.url}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {lookup.channels.length > 0 ? (
          <div>
            <SectionTitle>Channels read</SectionTitle>
            <ul className="space-y-1 text-[13px]">
              {lookup.channels.map((c) => (
                <li key={c.tgId}>
                  <span className="font-medium text-ink">{c.title}</span>
                  {c.username ? <span className="ml-1.5 font-mono text-[12px] text-muted">@{c.username}</span> : null}
                  {c.participants ? <span className="ml-1.5 text-[12px] text-muted">{formatNumber(c.participants)} subs</span> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- the open round

const chipClass = (active: boolean) =>
  `cursor-pointer rounded-full border px-3 py-1.5 text-[13px] transition ${
    active ? 'border-accent bg-accent-soft text-accent' : 'border-rule bg-card text-muted hover:text-ink'
  }`;

function QuestionBlock({
  question: q,
  draft,
  onChange,
}: {
  question: RoundQuestion;
  draft: AnswerDraft;
  onChange: (draft: AnswerDraft) => void;
}) {
  const ownActive = q.kind === 'choice' && draft.own.trim() !== '';
  return (
    <div>
      <p className="text-[14px] font-medium text-ink">{q.question}</p>
      {q.why ? <p className="mt-0.5 mb-2 text-[12.5px] text-muted">{q.why}</p> : null}
      {q.kind === 'text' ? (
        <Textarea
          value={draft.own}
          onChange={(e) => onChange(setOwnAnswer(q, draft, e.target.value))}
          placeholder={q.placeholder ?? ''}
          aria-label={q.question}
          className="mt-1 min-h-[70px]"
        />
      ) : (
        <>
          <div className="mt-1 flex flex-wrap gap-2">
            {(q.options ?? []).map((opt) => {
              const active = !ownActive && draft.chips.includes(opt);
              return (
                <button key={opt} type="button" aria-pressed={active} className={chipClass(active)} onClick={() => onChange(chooseOption(q, draft, opt))}>
                  {optionLabel(q.target, opt)}
                </button>
              );
            })}
          </div>
          <Input
            className="mt-2 max-w-md"
            value={draft.own}
            onChange={(e) => onChange(setOwnAnswer(q, draft, e.target.value))}
            placeholder={q.kind === 'multi' ? 'Add your own' : 'Or answer in your own words'}
            aria-label="Your own answer"
          />
        </>
      )}
      <div className="mt-2">
        <button
          type="button"
          aria-pressed={draft.doesntMatter}
          className={chipClass(draft.doesntMatter)}
          onClick={() => onChange(draft.doesntMatter ? { ...draft, doesntMatter: false } : doesntMatter(draft))}
        >
          Doesn’t matter
        </button>
      </div>
    </div>
  );
}

/** The round being answered: every question with its recommended answer prefilled, then the round note. */
export function OpenRound({
  round,
  questions,
  drafts,
  note,
  busy,
  onDraft,
  onNote,
  onNext,
  onGoodEnough,
}: {
  round: number;
  questions: RoundQuestion[];
  drafts: Record<string, AnswerDraft | undefined>;
  note: string;
  busy: boolean;
  onDraft: (questionId: string, draft: AnswerDraft) => void;
  onNote: (note: string) => void;
  onNext: () => void;
  onGoodEnough: () => void;
}) {
  return (
    <Card>
      <CardHeader title={`Round ${round}`} subtitle="Every answer is prefilled with my recommendation. Change only what you disagree with." />
      <div className="space-y-5 p-5">
        {questions.map((q) => (
          <QuestionBlock key={q.id} question={q} draft={drafts[q.id] ?? initialDraft(q)} onChange={(d) => onDraft(q.id, d)} />
        ))}
        <Field label="Anything else?" hint="Whatever the questions missed. The next round reads it.">
          <Textarea value={note} onChange={(e) => onNote(e.target.value)} aria-label="Anything else?" className="min-h-[60px]" />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={onNext} loading={busy} icon={<ArrowRight className="h-4 w-4" />}>
            Next round
          </Button>
          <Button onClick={onGoodEnough} disabled={busy} icon={<Sparkles className="h-4 w-4" />}>
            {GOOD_ENOUGH}
          </Button>
        </div>
      </div>
    </Card>
  );
}

/** A round that failed: Retry, and "Good enough" stays available. */
export function RoundFailure({
  message,
  busy,
  onRetry,
  onGoodEnough,
}: {
  message: string;
  busy: boolean;
  onRetry: () => void;
  onGoodEnough: () => void;
}) {
  return (
    <Callout tone="bad" title="The planner could not finish this round">
      <p>{message}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" onClick={onRetry} loading={busy} icon={<RotateCcw className="h-4 w-4" />}>
          Retry
        </Button>
        <Button onClick={onGoodEnough} disabled={busy}>
          {GOOD_ENOUGH}
        </Button>
      </div>
    </Callout>
  );
}

// ---------------------------------------------------------------- answered rounds

/** Answered rounds, collapsed. */
export function AnsweredRounds({ rounds }: { rounds: RoundRecord[] }) {
  return (
    <>
      {rounds.map((r, i) => (
        <details key={i} className="rounded-lg border border-rule bg-card px-5 py-3">
          <summary className="cursor-pointer text-[14px] font-medium text-ink">
            Round {i + 1} <span className="font-normal text-muted">· {r.answers.length} answered</span>
          </summary>
          <dl className="mt-3 space-y-2 text-[13px]">
            {r.answers.map((a) => (
              <div key={a.questionId}>
                <dt className="text-muted">{a.question}</dt>
                <dd className="whitespace-pre-line text-ink">
                  {optionLabel(a.target, a.answer)}
                  {a.how === 'doesnt_matter' ? <span className="ml-2 text-muted">(doesn’t matter)</span> : null}
                </dd>
              </div>
            ))}
            {r.note ? (
              <div>
                <dt className="text-muted">Anything else?</dt>
                <dd className="text-ink">{r.note}</dd>
              </div>
            ) : null}
          </dl>
        </details>
      ))}
    </>
  );
}

// ---------------------------------------------------------------- summary

const ReadOnlyList = ({ items }: { items: string[] }) =>
  items.length === 0 ? (
    <p className="text-[13px] text-muted">None.</p>
  ) : (
    <ol className="list-decimal space-y-1 pl-5 text-[13.5px] text-ink">
      {items.map((t, i) => (
        <li key={i}>{t}</li>
      ))}
    </ol>
  );

/** The interview summary, read-only (the editable version is a later ticket). */
export function InterviewSummaryView({ summary, builtWithoutPlanner }: { summary: InterviewSummary; builtWithoutPlanner: boolean }) {
  return (
    <Card>
      <CardHeader
        title="The brief"
        subtitle="What the filters and the writer will get."
        action={builtWithoutPlanner ? <Pill tone="warn" wrap>Built without the planner</Pill> : null}
      />
      <div className="space-y-4 p-5">
        <div>
          <SectionTitle>Digest language</SectionTitle>
          <p className="text-[13.5px] text-ink">{LANGUAGES[summary.language]?.label ?? summary.language}</p>
        </div>
        <div>
          <SectionTitle>Topic statement</SectionTitle>
          <p className="text-[13.5px] text-ink">{summary.topicStatement}</p>
        </div>
        <div>
          <SectionTitle>Coverage</SectionTitle>
          <ReadOnlyList items={summary.coverage} />
        </div>
        <div>
          <SectionTitle>Sections</SectionTitle>
          <ReadOnlyList items={summary.sections} />
        </div>
        <div>
          <SectionTitle>Filter rules</SectionTitle>
          <ReadOnlyList items={summary.filterRules} />
        </div>
        <div>
          <SectionTitle>Source note</SectionTitle>
          <p className="text-[13.5px] text-ink">{summary.sourceNote || <span className="text-muted">None.</span>}</p>
        </div>
        <div>
          <SectionTitle>Keywords</SectionTitle>
          <div className="flex flex-wrap gap-1.5">
            {summary.keywords.map((k) => (
              <span key={k} className="rounded-full border border-rule bg-[#f7f5ef] px-2.5 py-1 text-[12.5px]">
                {k}
              </span>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}
