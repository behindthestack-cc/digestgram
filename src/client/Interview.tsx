import React, { useState } from 'react';
import { ArrowRight, Loader2, RotateCcw, Sparkles } from 'lucide-react';
import { Button, Callout, Card, CardHeader, Field, Input, Pill, SectionTitle, Textarea, formatNumber } from './ui';
import { LastPostWords } from './LastPostWords';
import { LANGUAGES, isLanguageCode } from '../shared/languages';
import { SETTINGS_INFO } from './settingsCopy';
import { summaryBrief, chooseOption, initialDraft, setOwnAnswer, toggleDoesntMatter, type AnswerDraft } from '../shared/interviewAnswers';
import type { InterviewSummary, LookupResult, RoundAction, RoundQuestion, RoundRecord } from '../shared/planner';
import type { QuestionTarget } from '../shared/types';
import { checkBrief } from '../shared/briefCheck';
import { BriefWarnings, Chips, TextList } from './BriefFields';
import { priceWords } from '../shared/subscription';
import { PlannerSpend } from './PlannerSpend';

/** The language question's options are table codes: show each with its name. */
function optionLabel(target: QuestionTarget | undefined, option: string): string {
  return target === 'settings.language' && isLanguageCode(option) ? LANGUAGES[option].label : option;
}

const GOOD_ENOUGH = 'Good enough, build the brief';

// ---------------------------------------------------------------- lookup panel

/** "What I looked up", with the running "Planner spend". */
export function LookupPanel({ lookup, spendUsd, spendTokens }: { lookup: LookupResult; spendUsd: number; spendTokens?: number }) {
  return (
    <Card>
      <CardHeader
        title="What I looked up"
        subtitle={
          <>
            {lookup.sources.length} source{lookup.sources.length === 1 ? '' : 's'} · {lookup.channels.length} channel
            {lookup.channels.length === 1 ? '' : 's'} read · {lookup.searchCount} search{lookup.searchCount === 1 ? '' : 'es'} ·
            lookup cost {priceWords(lookup.costUsd, lookup.subscriptionTokens)}
          </>
        }
        action={<PlannerSpend usd={spendUsd} tokens={spendTokens} />}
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
                <li key={c.tgId} className="break-words">
                  <span className="font-medium text-ink">{c.title}</span>
                  {c.username ? <span className="ml-1.5 font-mono text-[12px] text-muted">@{c.username}</span> : null}
                  {c.participants ? <span className="ml-1.5 text-[12px] text-muted">{formatNumber(c.participants)} subs</span> : null}
                  <span className="ml-1.5">
                    <LastPostWords lastPost={c.lastPost} silent={c.silent} />
                  </span>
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
          onChange={(e) => onChange(setOwnAnswer(draft, e.target.value))}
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
            onChange={(e) => onChange(setOwnAnswer(draft, e.target.value))}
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
          onClick={() => onChange(toggleDoesntMatter(draft))}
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

/** The wait while a round call runs: "Good enough" builds the summary, the others write the next round. */
export function RoundBusy({ action }: { action: RoundAction }) {
  return (
    <span className="inline-flex items-center gap-2 text-[13px] text-muted">
      <Loader2 className="h-3.5 w-3.5 animate-spin" />
      {action === 'next' ? 'The planner is writing the next round…' : 'The planner is building the brief summary…'}
    </span>
  );
}

// ---------------------------------------------------------------- answered rounds

/** Answered rounds, collapsed. */
export function AnsweredRounds({ rounds }: { rounds: RoundRecord[] }) {
  // The mark of a used correction holds no questions and is not a round.
  return (
    <>
      {rounds.filter((r) => r.questions.length > 0).map((r, i) => (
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

/**
 * The interview summary, editable field by field. The brief check runs on the summary as edited
 * (same warning display as the Project page editor) and never blocks confirming. "Not quite"
 * runs the one correction round; once it was used the box is gone.
 */
export function InterviewSummaryEditor({
  summary,
  builtWithoutPlanner,
  correctionUsed,
  busy,
  onChange,
  onCorrect,
  onConfirm,
  children,
}: {
  summary: InterviewSummary;
  builtWithoutPlanner: boolean;
  correctionUsed: boolean;
  busy: boolean;
  onChange: (summary: InterviewSummary) => void;
  /** Absent when there is no planner round to correct (a skipped interview). Not offered for a summary built without the planner either: the correction needs it. */
  onCorrect?: (correction: string) => void;
  onConfirm: () => void;
  /** What else is decided before going on; it stands above the button. */
  children?: React.ReactNode;
}) {
  const [correction, setCorrection] = useState('');
  const set = <K extends keyof InterviewSummary>(key: K, value: InterviewSummary[K]) => onChange({ ...summary, [key]: value });
  return (
    <Card>
      <CardHeader
        title="The brief"
        subtitle="What the filters and the writer will get. Edit anything."
        action={builtWithoutPlanner ? <Pill tone="warn" wrap>Built without the planner</Pill> : null}
      />
      <div className="space-y-4 p-5">
        <div>
          <SectionTitle>Digest language</SectionTitle>
          <p className="text-[13.5px] text-ink">{isLanguageCode(summary.language) ? LANGUAGES[summary.language].label : summary.language}</p>
        </div>
        <div>
          <SectionTitle>Topic statement</SectionTitle>
          <Textarea
            aria-label="Topic statement"
            className="min-h-[60px]"
            value={summary.topicStatement}
            onChange={(e) => set('topicStatement', e.target.value)}
          />
        </div>
        <TextList title="Coverage" noun="coverage topic" items={summary.coverage} onChange={(v) => set('coverage', v)} reorder />
        <TextList title="Sections" noun="section" items={summary.sections} onChange={(v) => set('sections', v)} reorder />
        <TextList title="Filter rules" noun="filter rule" items={summary.filterRules} onChange={(v) => set('filterRules', v)} />
        <div>
          <SectionTitle>Source note</SectionTitle>
          <Textarea
            aria-label="Source note"
            className="min-h-[60px]"
            value={summary.sourceNote}
            onChange={(e) => set('sourceNote', e.target.value)}
          />
        </div>
        <Chips items={summary.keywords} onChange={(v) => set('keywords', v)} />

        <BriefWarnings warnings={checkBrief(summaryBrief(summary), summary.language)} />

        {!onCorrect || builtWithoutPlanner ? null : correctionUsed ? (
          <p className="text-[12.5px] text-muted">The correction round was used. Edit the fields above for anything else.</p>
        ) : (
          <Field label="Not quite: …" hint="Say what is off. The planner revises your edited brief, once.">
            <Textarea
              aria-label="Not quite"
              className="min-h-[60px]"
              value={correction}
              onChange={(e) => setCorrection(e.target.value)}
            />
            <div className="mt-2">
              <Button size="sm" onClick={() => onCorrect(correction)} loading={busy} disabled={busy || correction.trim() === ''}>
                Rewrite the brief
              </Button>
            </div>
          </Field>
        )}

        {children}

        <div>
          <Button variant="primary" onClick={onConfirm} disabled={busy} icon={<ArrowRight className="h-4 w-4" />}>
            Choose seed channels
          </Button>
        </div>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- describe step

/** Step 0: the name and the description, then the interview or "Skip, I'll write the brief myself". */
export function DescribeStep({
  name,
  description,
  busy,
  error,
  onName,
  onDescription,
  onStart,
  onSkip,
}: {
  name: string;
  description: string;
  busy: boolean;
  error: string | null;
  onName: (name: string) => void;
  onDescription: (description: string) => void;
  onStart: () => void;
  onSkip: () => void;
}) {
  const incomplete = description.trim().length < 10 || name.trim().length < 2;
  return (
    <Card>
      <CardHeader title="What bubble do you want to follow?" subtitle="One or two sentences is enough — the planner turns it into a brief." />
      <div className="space-y-4 p-5">
        <Field label="Project name" required info={SETTINGS_INFO.name}>
          <Input value={name} onChange={(e) => onName(e.target.value)} placeholder="e.g. German fintech scene" />
        </Field>
        <Field label="Describe the bubble" required info={SETTINGS_INFO.description}>
          <Textarea
            value={description}
            onChange={(e) => onDescription(e.target.value)}
            placeholder="e.g. German-speaking Telegram channels about payments, fintech regulation and banking APIs. I care about product launches, funding and regulatory decisions — not hiring posts or memes."
          />
        </Field>
        {error ? <Callout tone="bad">{error}</Callout> : null}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={onStart} loading={busy} disabled={incomplete} icon={<Sparkles className="h-4 w-4" />}>
            Generate the interview
          </Button>
          <Button onClick={onSkip} disabled={incomplete || busy}>
            Skip, I'll write the brief myself
          </Button>
        </div>
      </div>
    </Card>
  );
}
