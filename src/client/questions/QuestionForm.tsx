// The form of a question, everything on one page: the question, the columns, the language, what it
// costs and the start; the rest under “More”.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { Callout, Field, Select, Textarea } from '../ui';
import { latestOnly } from '../selection/latestOnly';
import { columnProblems } from '../../shared/columnCheck';
import { LANGUAGES, LANGUAGE_CODES, isLanguageCode } from '../../shared/languages';
import { MAX_QUESTION_LENGTH } from '../../shared/questions';
import { TRIAL_POSTS } from '../../shared/trials';
import { countWords } from '../../shared/words';
import type { QuestionBody, QuestionEstimate, QuestionFormData } from '../../shared/questionForm';
import { ColumnEditor, columnOf } from './ColumnEditor';
import {
  autoLanguage,
  bodyOf,
  draftStart,
  drawProblem,
  estimateBodyOf,
  filledWith,
  forgetDraft,
  loadDraft,
  needsComments, onlyPostsOf,
  partCharsProblem,
  sameAsked,
  saveDraft,
  startingState,
  stateOf,
  trialKey,
  withoutMissingPrompt,
  type FormState,
} from './draft';
import { costLabel, EstimateStart, type EstimateShown } from './EstimateStart';
import { TrialSection } from './Trial';
import { ScopeCheckSection } from '../scopeCheck/ScopeCheckSection';
import { OriginChoice } from './OriginChoice';
import { WhichPosts } from './WhichPosts';
import { useClaudeName } from '../claudeModels';
import { MoreSettings, missingModels, type ModelList } from './MoreSettings';
import { PromptChoice } from './PromptChoice';
import { CommentsChoice } from './CommentsChoice';
import { SaveAsPrompt } from './SaveAsPrompt';
import { SuggestColumns } from './SuggestColumns';

const PAUSE = 500;

type Answered = { key: string; estimate?: QuestionEstimate; failed?: string };

const withoutDraw = (key: string): string => JSON.stringify({ ...(JSON.parse(key) as object), draw: undefined });

/** The estimate for the form as it is now, asked after a pause; the last one stays until the new one is there. */
function useEstimate(selectionId: string, body: QuestionBody, triedId: string | null): EstimateShown {
  const key = JSON.stringify(body);
  const [last, setLast] = useState<Answered | null>(null);
  const [estimate, setEstimate] = useState<QuestionEstimate | null>(null);
  const asker = useRef<ReturnType<typeof latestOnly<string, Answered>> | null>(null);
  asker.current ??= latestOnly(
    (asked: string) =>
      api.questionEstimate(selectionId, JSON.parse(asked) as QuestionBody).then(
        (r): Answered => ({ key: asked, estimate: r.estimate }),
        (err: Error): Answered => ({ key: asked, failed: err.message }),
      ),
    (answer) => {
      setLast(answer);
      if (answer.estimate) setEstimate(answer.estimate);
    },
    () => {},
    PAUSE,
  );
  // The numbers of a trial that has ended make the same question's estimate closer.
  useEffect(() => asker.current!.ask(key), [key, triedId]);
  useEffect(() => () => asker.current!.stop(), []);
  // Another number of the draw changes only the trial's cost a little: the rest still holds.
  const current = last !== null && withoutDraw(last.key) === withoutDraw(key);
  return { estimate, current, failed: current ? (last?.failed ?? null) : null };
}

/**
 * The columns. A supplied prompt brings five of them, which would stand between the choice and “Ask”:
 * they are folded to their names until somebody wants to change them.
 */
function Columns({ fold, changed, ...editor }: { fold: string | null; changed: boolean } & React.ComponentProps<typeof ColumnEditor>) {
  /** The prompt whose columns were opened: they stay open, also when a change is taken back. */
  const [opened, setOpened] = useState<string | null>(null);
  if (fold === null) return <ColumnEditor {...editor} />;
  const names = editor.columns.map((c) => c.name).filter(Boolean);
  const wrong = editor.showAll && columnProblems(editor.columns.map(columnOf)).some(Boolean);
  return (
    <details
      key={fold}
      data-columns
      open={changed || wrong || opened === fold}
      onToggle={(e) => setOpened(e.currentTarget.open ? fold : null)}
      className="rounded-md border border-rule p-3"
    >
      <summary className="cursor-pointer text-[13px] break-words text-ink">
        {countWords(editor.columns.length, 'column')}
        {names.length > 0 ? `: ${names.join(', ')}` : ''} <span className="text-accent underline">Change them</span>
      </summary>
      <div className="mt-3">
        <ColumnEditor {...editor} />
      </div>
    </details>
  );
}

/** The language a question gets when none is chosen, in words. */
const projectsLanguage = (code: string, supplied: boolean): string =>
  isLanguageCode(code) ? `${LANGUAGES[code].label} (the project’s)` : autoLanguage(supplied);

export function QuestionForm({
  selectionId,
  data: loaded,
  kept,
  fromId,
  initial,
  question = '',
  onAsk,
}: {
  selectionId: string;
  data: QuestionFormData;
  /** How many posts the selection kept. */
  kept?: number;
  fromId: string | null;
  /** The question written under a result (#113). */
  question?: string;
  /** Only for tests; a kept draft or the starting values otherwise. */
  initial?: FormState;
  onAsk: (question: QuestionBody) => Promise<void>;
}) {
  const claudeAsked = useClaudeName();
  const [prompts, setPrompts] = useState(loaded.prompts ?? []);
  // With the prompts saved in this form, which say as well what is read.
  const data = useMemo(() => ({ ...loaded, prompts }), [loaded, prompts]);
  // A draft is of one start: from an analysis, after a result and with its question.
  const draft = draftStart(fromId, data.after?.only, question);
  /** The form as it was opened: an earlier question keeps the prompt it was asked from. */
  const opened = (): FormState => ({
    ...startingState(data, question),
    ...(fromId && data.from?.prompt ? { basedOn: { analysis: data.from.analysis ?? fromId } } : {}),
  });
  const [state, setState] = useState<FormState>(() => withoutMissingPrompt(initial ?? loadDraft(selectionId, draft, data) ?? opened(), prompts));
  const [pending, setPending] = useState<{ name: string | null; state: FormState } | null>(null);
  const [models, setModels] = useState<ModelList>('loading');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  // For this one question only: it is kept neither with the draft nor anywhere else.
  const [checkOn, setCheckOn] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const change = (patch: Partial<FormState>) => setState((s) => ({ ...s, ...patch }));

  useEffect(() => {
    api.models().then(
      (r) => setModels(r.chat),
      () => setModels(null),
    );
  }, []);
  // Kept while it is written, so that going back or a reload doesn't lose what was written.
  useEffect(() => {
    if (!started.current) saveDraft(selectionId, draft, state, data);
  }, [selectionId, draft, state, data]);

  const estimateBody = useMemo(
    () => ({ ...estimateBodyOf(state, data), ...(drawProblem(state.draw) ? {} : { draw: Number(state.draw) }) }),
    [state, data],
  );
  /** The last trial that has ended. */
  const [triedId, setTriedId] = useState<string | null>(null);
  const shown = useEstimate(selectionId, estimateBody, triedId);

  const onlyPosts = onlyPostsOf(state, data);
  const commentSet = data.commentSets?.find((s) => s.id === state.comments);
  // Of all posts of the selection the numbers are known at once, so that the choice is seen before
  // anything can be started. Of cited ones only the estimate knows them.
  const commented = commentSet && kept !== undefined && !estimateBody.only ? { posts: commentSet.posts, of: kept } : shown.estimate?.commented;
  const asking = trialKey({ ...state, onlyPosts });

  /** A trial of the form as it is now, with the number typed, or the one given for other posts. */
  const tryIt = async (others: number | null) => {
    setSent(true);
    const problem = columnProblems(state.columns.map(columnOf)).some(Boolean)
      ? 'Nothing was tried: a column above needs a change.'
      : (partCharsProblem(state.partChars) ?? (others === null ? drawProblem(state.draw) : null));
    if (problem) throw new Error(problem);
    const draw = others ?? Number(state.draw);
    const { trialId, runId } = await api.startTrial(selectionId, { ...bodyOf(state, data), draw });
    change({ draw: String(draw), trial: { id: trialId, runId, asked: asking } });
  };
  const posts = shown.estimate?.trial?.posts ?? TRIAL_POSTS;
  const selected = shown.estimate?.posts;
  const trialCost = costLabel({ ...shown, estimate: shown.estimate?.trial ? { ...shown.estimate, costUsd: shown.estimate.trial.costUsd, costHighUsd: shown.estimate.trial.costHighUsd } : null });

  const ask = async () => {
    if (started.current) return; // A second click before the button is disabled.
    setSent(true);
    setError(null);
    // What is wrong with a column is said at the column; the part size may be folded away under “More”.
    if (columnProblems(state.columns.map(columnOf)).some(Boolean)) return setError('Nothing was asked: a column above needs a change.');
    const size = partCharsProblem(state.partChars);
    if (size) return setError(size);
    setBusy(true);
    try {
      started.current = true;
      await onAsk({ ...bodyOf(state, data), ...(checkOn ? {} : { scopeCheck: false }) });
      forgetDraft(selectionId, draft);
    } catch (err) {
      started.current = false;
      setError((err as Error).message);
      setBusy(false);
      // The prompt may have been deleted in another tab: then the next click asks without it.
      if (state.basedOn && 'prompt' in state.basedOn) {
        api.prompts().then(
          (r) => {
            setPrompts(r.prompts);
            setState((s) => withoutMissingPrompt(s, r.prompts));
          },
          () => {},
        );
      }
    }
  };

  const from = data.from;
  const basedOn = state.basedOn;
  const chosen = basedOn && 'prompt' in basedOn ? (prompts.find((p) => p.id === basedOn.prompt) ?? null) : null;
  const empty = startingState({ ...data, from: null });
  /** The values the form was filled with. */
  const original = chosen ? stateOf(chosen.values, data) : startingState(data);
  const choose = (id: string | null) => {
    setError(null);
    const prompt = prompts.find((p) => p.id === id);
    const next = prompt ? stateOf(prompt.values, data, { prompt: prompt.id }) : empty;
    if (sameAsked(state, empty, data) || sameAsked(state, original, data)) {
      setPending(null);
      return setState((s) => filledWith(s, next));
    }
    setPending({ name: prompt?.name ?? null, state: next });
  };
  // An earlier question's prompt has its own wording too: that isn't a change of the user's.
  const source = chosen ?? (basedOn && 'analysis' in basedOn ? prompts.find((p) => p.id === data.from?.prompt?.id) : undefined);
  const originals = source ? stateOf(source.values, data).instructions : data.defaults.instructions;
  const supplied = prompts.some((p) => p.kind === 'supplied' && p.values.question === state.question.trim());
  const missing = missingModels(models, state, claudeAsked('reader') !== null);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void ask();
      }}
      // Enter in a one-line field must not start a question that costs money.
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault();
      }}
      className="space-y-5"
    >
      {prompts.length > 0 ? (
        <PromptChoice
          prompts={prompts}
          chosen={chosen?.id ?? null}
          earlier={basedOn && 'analysis' in basedOn ? (data.from?.prompt?.name ?? null) : null}
          changed={Boolean(chosen && !sameAsked(state, original, data))}
          pending={pending}
          onChoose={choose}
          onReplace={() => {
            setState((s) => filledWith(s, pending!.state));
            setPending(null);
          }}
          onKeep={() => setPending(null)}
        />
      ) : null}
      {from && from.language === null ? (
        <Callout tone="warn">
          The earlier answer was in {from.languageName || 'a language'} that isn’t offered any more, so the project’s language is chosen.
        </Callout>
      ) : null}
      {missing.length > 0 ? (
        <Callout tone="warn">
          The model {missing.join(', ')} isn’t in the endpoint’s list any more. Choose another under “More”.
        </Callout>
      ) : null}
      {data.after ? <WhichPosts after={data.after} cited={state.cited ?? false} onChange={(cited) => change({ cited })} /> : null}
      <div className="space-y-2">
        <Field label="Your question">
          <Textarea
            dir="auto"
            value={state.question}
            maxLength={MAX_QUESTION_LENGTH}
            placeholder="What do the posts say about the new bridge, and who says it?"
            onChange={(e) => change({ question: e.target.value })}
          />
        </Field>
        <SuggestColumns selectionId={selectionId} question={state.question} hideOrigin={state.hideOrigin} columns={state.columns} onChange={(columns) => change({ columns })} onBusy={setSuggesting} />
      </div>
      <div>
        <p className="text-[13px] font-medium text-ink">Columns (optional)</p>
        <p className="mt-0.5 mb-2 text-[12.5px] text-muted">
          The table always has the quote, its translation and its post. A column notes one more thing about every quote.
          {state.columns.some((c) => c.type === 'list') ? ' The values of a fixed list are shown as typed here, whatever the language of the answer.' : ''}
        </p>
        <Columns
          fold={chosen?.kind === 'supplied' ? chosen.id : null}
          changed={JSON.stringify(state.columns.map(columnOf)) !== JSON.stringify(original.columns.map(columnOf))}
          columns={state.columns}
          showAll={sent}
          onChange={(columns) => change({ columns })}
        />
      </div>
      <Field label="Language of the answer and the translations">
        <Select value={state.language} onChange={(e) => change({ language: e.target.value })}>
          <option value="">{projectsLanguage(data.defaults.projectLanguage, supplied)}</option>
          {isLanguageCode(data.defaults.projectLanguage) || state.language === 'auto' ? (
            <option value="auto">{autoLanguage(supplied)}</option>
          ) : null}
          {LANGUAGE_CODES.map((code) => (
            <option key={code} value={code}>
              {LANGUAGES[code].label}
            </option>
          ))}
        </Select>
      </Field>
      <CommentsChoice
        selectionId={selectionId}
        sets={data.commentSets ?? []}
        chosen={state.comments}
        gone={Boolean(from?.commentSet) && !data.commentSets?.some((s) => s.id === from?.commentSet) && (from?.analysis ? 'elsewhere' : true)}
        needed={Boolean(chosen?.needsComments)}
        onChange={(comments) => change({ comments })}
        commented={commented}
        only={onlyPosts}
        onOnly={(onlyPosts) => change({ onlyPosts })}
        goneOnly={from?.onlyCommented}
      />
      {data.origins ? <OriginChoice names={data.origins} hidden={state.hideOrigin ?? false} onChange={(hideOrigin) => change({ hideOrigin })} /> : null}
      <ScopeCheckSection
        selectionId={selectionId}
        question={state.question}
        columns={estimateBody.columns}
        suggesting={suggesting}
        cited={state.cited ?? false}
        aboutComments={needsComments(state, data)}
        on={checkOn}
        onToggle={setCheckOn}
        postQuestion={data.from?.postQuestion && data.from.question === state.question ? data.from.postQuestion : undefined}
        onlyCommented={commentSet !== undefined && onlyPosts && commented !== undefined && commented.posts < commented.of}
      />
      {selected === 0 ? null : (
        <TrialSection
          trialId={state.trial?.id ?? null}
          cost={trialCost}
          posts={posts}
          all={selected !== undefined && selected <= TRIAL_POSTS}
          draw={state.draw}
          stale={state.trial !== null && state.trial.asked !== asking}
          language={state.language || data.defaults.projectLanguage}
          start={tryIt}
          onEnded={setTriedId}
          onGone={() => change({ trial: null })}
        />
      )}
      {error ? <Callout tone="bad">{error}</Callout> : null}
      <EstimateStart
        shown={shown}
        busy={busy}
        onStart={() => void ask()}
        label={state.trial ? `Run it on ${selected === 1 ? 'the' : 'all'} ${selected === undefined ? 'posts' : countWords(selected, 'post')}` : 'Ask'}
      />
      <SaveAsPrompt
        what={() => ({ values: bodyOf(state, data) })}
        onSaved={(prompt) => {
          setPrompts((all) => [...all, prompt]);
          change({ basedOn: { prompt: prompt.id } });
        }}
      />
      <MoreSettings state={state} data={data} models={models} onChange={change} originals={originals} />
    </form>
  );
}
