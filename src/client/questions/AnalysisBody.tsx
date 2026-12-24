// What a question's page shows. What wasn't read comes before anything that was found.

import React, { useEffect, useMemo, useState } from 'react';
import { Ban, BookOpen } from 'lucide-react';
import { Button, Callout, Card, formatDateTime, formatNumber, formatUsd } from '../ui';
import { SaveAsPrompt } from './SaveAsPrompt';
import { Findings } from './Findings';
import { FindingFilters } from './FindingFilters';
import { PostDialog } from './PostDialog';
import { ChooseBar } from './ChooseBar';
import { QuestionBox } from './QuestionBox';
import { MadeFromItList } from '../madeFrom/MadeFromIt';
import { CitedBy } from '../madeFrom/ResultName';
import { columnsShown, readColumnView, storeColumnView } from './columnView';
import { facetsOf, filterFindings, isFiltered, NO_FILTER, NO_SORT, sortFindings } from '../../shared/findingFilter';
import { DeleteButton } from '../deletion/DeleteButton';
import type { FindingViewState } from './useFindingView';
import { AnswerCard, MissingAnswer } from './Answer';
import { Counts } from './Counts';
import { RunLog } from '../runs/RunLog';
import { costWords } from './EstimateStart';
import { countWords } from '../../shared/words';
import { usdRange } from '../selection/words';
import type { CostRange } from '../../shared/questionForm';
import type { ChoiceRequest } from '../../shared/findingChoice';
import type { AnalysisView, FindingView } from '../../shared/questions';
import type { RunEvent, RunSummary } from '../../shared/types';

export function AnalysisBody({
  analysis: a,
  findings,
  run = null,
  events = [],
  cancelling = false,
  onCancel = () => {},
  writing = false,
  onWrite = () => {},
  reading = false,
  readingCost,
  onReadMissing = () => {},
  focus,
  view,
  onExclude = async () => [],
  onInclude = async () => [],
  rewriting = false,
  onRewrite = () => {},
  rewriteCost,
  onDeleted = () => {},
  stacked = false,
  choosing = false,
  onChoose = () => {},
}: {
  /** Set while a selection is being made from findings. */
  choosing?: boolean;
  onChoose?: (request: ChoiceRequest) => void;
  analysis: AnalysisView;
  findings: FindingView[];
  /** Its job, once it is known: the cost, and why it ended. */
  run?: RunSummary | null;
  events?: RunEvent[];
  cancelling?: boolean;
  onCancel?: () => void;
  /** Set while the answer is being asked for. */
  writing?: boolean;
  onWrite?: () => void;
  /** Set while the reading of the missing parts is being asked for. */
  reading?: boolean;
  /** What reading the missing parts and writing the answer anew costs; null when unknown, undefined while asked. */
  readingCost?: CostRange | null;
  onReadMissing?: () => void;
  /** The number of the finding to show. */
  focus?: number;
  /** The filter and sorting, kept in the address by the page; the plain table without it. */
  view?: FindingViewState;
  /** Both answer with the numbers that changed; with none when it didn't work. */
  onExclude?: (numbers: number[], reason?: string) => Promise<number[]>;
  onInclude?: (numbers: number[]) => Promise<number[]>;
  rewriting?: boolean;
  onRewrite?: () => void;
  /** What writing the answer again costs; null when unknown, undefined while asked. */
  rewriteCost?: CostRange | null;
  onDeleted?: () => void;
  /** Beside another analysis: narrow, so cards. */
  stacked?: boolean;
}) {
  const running = a.status === 'running';
  const writingNow = running && (run?.phase === 'reconcile' || run?.stats.writingOnly === true);
  const idPrefix = stacked ? `${a.id}-` : '';
  return (
    <div className="space-y-5">
      <header>
        <p className="text-[11.5px] font-semibold tracking-wider break-words text-muted uppercase">
          <a className="hover:text-accent" href={`#/project/${a.projectId}`}>
            {a.projectName || 'project'}
          </a>{' '}
          ·{' '}
          <a className="hover:text-accent" href={`#/selection/${a.selectionId}`}>
            {a.selectionName ? <bdi>{a.selectionName}</bdi> : 'selection'}
          </a>{' '}
          · question
        </p>
        <h1 dir="auto" className="mt-0.5 text-[20px] font-semibold tracking-tight break-words whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">
          {a.question}
        </h1>
        {a.only ? (
          <p className="mt-1 text-[12.5px] break-words text-muted [overflow-wrap:anywhere]">
            Asked of only {countWords(a.only.posts, 'post')}, {a.only.posts === 1 ? 'the one' : 'those'} <CitedBy only={a.only} />.
          </p>
        ) : null}
        <MadeFromItList items={a.madeFromIt} className="mt-1" />
        {a.madeFrom ? (
          <p className="mt-1 text-[12.5px] text-muted">
            The findings were taken over from{' '}
            {a.madeFrom.deleted ? (
              'an analysis, which was deleted.'
            ) : (
              <>
                <a className="text-accent underline" href={`#/analysis/${a.madeFrom.id}`}>
                  the analysis of {formatDateTime(a.madeFrom.createdAt)}
                </a>
                . No post was read again.
              </>
            )}
          </p>
        ) : null}
        {a.prompt ? (
          <p className="mt-1 text-[12.5px] break-words text-muted [overflow-wrap:anywhere]">
            Prompt: <bdi className="text-ink">{a.prompt.name}</bdi>
            {a.prompt.wording !== null ? `, wording ${a.prompt.wording}` : a.prompt.changedAt ? `, as saved ${formatDateTime(a.prompt.changedAt)}` : ''}
            {a.prompt.changed ? ' · changed before asking' : ''}
          </p>
        ) : null}
        <div className="mt-2 space-y-2">
          <p>
            <a className="text-[13px] text-accent underline" href={`#/selection/${a.selectionId}/ask?from=${a.id}`}>
              Ask again with changes
            </a>
          </p>
          <SaveAsPrompt what={() => ({ fromAnalysis: a.id })} />
        </div>
      </header>

      <Unread analysis={a} busy={reading} cost={readingCost} onRead={onReadMissing} />

      {running ? (
        <Card className="space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13.5px] text-ink">
              {writingNow
                ? 'Writing the answer from the findings.'
                : `Reading: ${formatNumber(a.postsRead)} of ${countWords(a.posts, 'post')} read so far.`}
            </p>
            <Button variant="danger" size="sm" onClick={onCancel} loading={cancelling} icon={<Ban className="h-3.5 w-3.5" />}>
              Cancel
            </Button>
          </div>
          {writingNow ? null : (
          <div
            role="progressbar"
            aria-label="Posts read"
            aria-valuenow={a.postsRead}
            aria-valuemin={0}
            aria-valuemax={a.posts}
            className="h-2 overflow-hidden rounded-full bg-[#f3f0e9]"
          >
            <div className="h-full bg-accent transition-all" style={{ width: `${(100 * a.postsRead) / Math.max(1, a.posts)}%` }} />
          </div>
          )}
          {cancelling ? (
            <p className="text-[12.5px] text-muted">
              {writingNow
                ? 'Stopping: no further request is sent. If the one on its way is the last, its answer is kept, because it is paid.'
                : 'Stopping. The parts being read now are finished and kept.'}
            </p>
          ) : null}
        </Card>
      ) : null}

      <div className="space-y-2">
        <p className="text-[14px] text-ink">{countSentence(a)}</p>
        <p className="text-[12.5px] break-words text-muted">
          Read by the model <span className="font-mono [overflow-wrap:anywhere]">{a.reader}</span>
          {a.answer?.model ? (
            <>
              {' '}
              · answer by <span className="font-mono [overflow-wrap:anywhere]">{a.answer.model}</span>
            </>
          ) : null}{' '}
          · in {a.language}
          {run ? ` · cost ${formatUsd(a.costUsd)}${estimatedWords(a)}` : ''}
          {a.runId ? (
            <>
              {' · '}
              <a className="text-accent underline" href={`#/run/${a.runId}`}>
                Run log
              </a>
            </>
          ) : null}
        </p>
      </div>

      {a.answer && a.excludedSince > 0 ? (
        <Callout tone="warn">
          <p className="mb-2">
            {a.excludedSince === 1 ? '1 finding was' : `${formatNumber(a.excludedSince)} findings were`} excluded since this answer was written, so
            it still rests on {a.excludedSince === 1 ? 'it' : 'them'}.
          </p>
          <Button size="sm" onClick={onRewrite} loading={rewriting}>
            Write the answer again
          </Button>
          <span className="ms-2 text-[12.5px]">
            A new analysis; this one stays as it is. No post is read again
            {rewriteCost === undefined ? '' : `; ${answerCostWords(rewriteCost)}`}.
          </span>
        </Callout>
      ) : null}

      {a.answer ? <AnswerCard analysis={a} idPrefix={idPrefix} /> : running || a.postsRead === 0 ? null : <MissingAnswer run={run} writing={writing} onWrite={onWrite} />}

      {a.unverified > 0 ? (
        <Callout tone="warn">
          {a.unverified === 1 ? '1 finding is' : `${formatNumber(a.unverified)} findings are`} marked “unverified”: the reader didn’t quote the
          post’s words, or named a post it wasn’t given. Don’t rely on a marked finding.
        </Callout>
      ) : null}

      <Counts columns={a.columns} findings={findings} names={a.answer?.names} />

      {findings.length > 0 ? (
        <Table
          analysis={a}
          findings={findings}
          focus={focus}
          view={view}
          onExclude={onExclude}
          onInclude={onInclude}
          choosing={choosing}
          onChoose={running ? undefined : onChoose}
          stacked={stacked}
          idPrefix={idPrefix}
        />
      ) : null}

      {running ? null : <QuestionBox selectionId={a.selectionId} after={{ kind: 'analysis', id: a.id }} />}

      {running ? null : (
        <div className="flex justify-end">
          <DeleteButton kind="analysis" id={a.id} onDeleted={onDeleted} />
        </div>
      )}

      {running ? <RunLog events={events} /> : null}
    </div>
  );
}

/** The findings with their filter, their sorting, the columns of the view and the opened post. */
function Table({
  analysis: a,
  findings,
  focus,
  view: fromAddress,
  onExclude,
  onInclude,
  choosing,
  onChoose,
  stacked,
  idPrefix,
}: {
  choosing: boolean;
  /** Undefined while the findings can still change. */
  onChoose?: (request: ChoiceRequest) => void;
  analysis: AnalysisView;
  findings: FindingView[];
  focus?: number;
  view?: FindingViewState;
  onExclude: (numbers: number[], reason?: string) => Promise<number[]>;
  onInclude: (numbers: number[]) => Promise<number[]>;
  stacked: boolean;
  idPrefix: string;
}) {
  const view: FindingViewState = fromAddress ?? { filter: NO_FILTER, sort: NO_SORT, onChange: () => {} };
  const { filter, sort } = view;
  const names = a.answer?.names;
  // The filter is made anew at every render; what it says is what has to be computed again.
  const asked = JSON.stringify([filter, sort]);
  const { shown, facets } = useMemo(
    () => ({ shown: sortFindings(filterFindings(findings, filter, a.columns, names), sort), facets: facetsOf(findings, filter, a.columns, names) }),
    [findings, asked, a.columns, names],
  );
  const [columnView, setColumnView] = useState(() => readColumnView(a.id));
  const [open, setOpen] = useState<number | null>(null);
  /** The findings excluded together a moment ago, to take back. */
  const [bulk, setBulk] = useState<number[] | null>(null);
  useEffect(() => setBulk(null), [asked]);
  const [marked, setMarked] = useState<ReadonlySet<number>>(new Set());
  const mark = (id: number, on: boolean) =>
    setMarked((old) => {
      const next = new Set(old);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const filtered = isFiltered(filter);
  // The server refuses it while a job runs: numbers move while posts are read, and an answer being written has its findings already.
  const changeable = a.status !== 'running';
  const excludable = filtered && changeable ? shown.filter((f) => !f.excluded) : [];
  const opened = open === null ? undefined : findings.find((f) => f.number === open);
  return (
    <div className="space-y-3">
      <FindingFilters
        columns={a.columns}
        facets={facets}
        view={view}
        columnView={columnView}
        stacked={stacked}
        onColumnView={(next) => {
          setColumnView(next);
          storeColumnView(a.id, next);
        }}
      />
      {filtered || (bulk && changeable) ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]" role="status">
          {filtered ? (
            <>
              <span className="text-ink">
                {formatNumber(shown.length)} of {countWords(findings.length, 'finding')}
              </span>
              <button type="button" className="cursor-pointer text-accent underline" onClick={() => view.onChange(NO_FILTER, sort)}>
                Clear filters
              </button>
              {excludable.length > 0 ? (
                <button
                  type="button"
                  className="cursor-pointer text-accent underline"
                  onClick={() => void onExclude(excludable.map((f) => f.number)).then((changed) => changed.length > 0 && setBulk(changed))}
                >
                  Exclude all {formatNumber(excludable.length)}
                </button>
              ) : null}
            </>
          ) : null}
          {bulk && changeable ? (
            <span>
              {countWords(bulk.length, 'finding')} excluded.{' '}
              <button type="button" className="cursor-pointer text-accent underline" onClick={() => void onInclude(bulk).then((changed) => changed.length > 0 && setBulk(null))}>
                Undo
              </button>
            </span>
          ) : null}
        </div>
      ) : null}
      {onChoose ? (
        <ChooseBar
          findings={findings}
          marked={marked}
          filter={filter}
          columns={a.columns}
          names={names}
          busy={choosing}
          onChoose={onChoose}
          onClear={() => setMarked(new Set())}
        />
      ) : null}
      {shown.length > 0 ? (
        <Findings
          // A new filter or order starts at the top again.
          key={asked}
          columns={a.columns}
          shownColumns={columnsShown(a.columns.length, columnView)}
          findings={shown}
          names={names}
          focus={focus}
          stacked={stacked}
          idPrefix={idPrefix}
          onOpen={setOpen}
          marked={marked}
          onMark={onChoose ? mark : undefined}
          onExclude={changeable ? (number, reason) => void onExclude([number], reason) : undefined}
          onInclude={changeable ? (number) => void onInclude([number]) : undefined}
        />
      ) : null}
      {opened ? <PostDialog analysis={a} finding={opened} idPrefix={idPrefix} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

/** What was estimated before the start, beside the real cost. */
function estimatedWords({ estimate }: AnalysisView): string {
  if (!estimate) return '';
  return estimate.costUsd === null ? ' (no estimate: the price wasn’t known)' : ` (estimated ${usdRange(estimate.costUsd, estimate.costHighUsd)})`;
}

/** What writing the answer again costs, as a part of a sentence. */
function answerCostWords(cost: CostRange | null): string {
  if (!cost || cost.costUsd === null || cost.costHighUsd === null) return 'the price isn’t known';
  const words = usdRange(cost.costUsd, cost.costHighUsd);
  return `the answer costs ${words.startsWith('under') || words.includes(' to ') ? words : `about ${words}`}`;
}

function countSentence(a: AnalysisView): string {
  const read = a.postsRead === a.posts;
  // Of cited posts, the line above has said how many.
  const all = a.only
    ? a.posts === 1 ? 'The cited post was read.' : 'All the cited posts were read.'
    : a.posts === 1 ? 'The 1 post the selection kept was read.' : `All ${formatNumber(a.posts)} posts the selection kept were read.`;
  // Where the answer says that nothing was found, this doesn't say it again.
  const found =
    a.findings === 0 && a.answer
      ? ''
      : a.findings === 0
      ? a.status === 'running'
        ? 'Nothing found yet.'
        : read
          ? 'Nothing about this question was found in them.'
          : a.postsRead > 0
            ? `Nothing about this question was found in the ${countWords(a.postsRead, 'post')} that ${a.postsRead === 1 ? 'was' : 'were'} read.`
            : ''
      : a.postsWithFindings === 0
        ? `${countWords(a.findings, 'finding')}, but none from a post the reader was given.`
        : `${formatNumber(a.postsWithFindings)} of ${read ? 'them' : `the ${formatNumber(a.postsRead)} posts read`} gave findings (${countWords(a.findings, 'finding')}).`;
  return read ? `${all} ${found}`.trim() : found;
}

/** Which posts weren't read, why, and how to have them read. While it runs, only the parts that failed: the others are still to come. */
function Unread({
  analysis: a,
  busy,
  cost,
  onRead,
}: {
  analysis: AnalysisView;
  busy: boolean;
  cost?: CostRange | null;
  onRead: () => void;
}) {
  const running = a.status === 'running';
  const missing = a.parts.filter((p) => (running ? p.state === 'failed' : p.state !== 'read'));
  if (missing.length === 0) return null;
  const notReached =
    a.reading?.error ?? (a.reading?.status === 'cancelled' ? 'The question was cancelled before their turn came.' : 'Their turn didn’t come.');
  const posts = new Map<string, number>();
  for (const piece of missing.flatMap((p) => p.unread ?? [p])) {
    if (running && piece.error === null) continue;
    const why = piece.error ?? notReached;
    posts.set(why, (posts.get(why) ?? 0) + piece.posts);
  }
  const total = [...posts.values()].reduce((n, p) => n + p, 0);
  return (
    <Callout
      tone="bad"
      title={`${formatNumber(total)} of ${countWords(a.posts, 'post')} ${total === 1 ? 'wasn’t' : 'weren’t'} read, in ${countWords(missing.length, 'part')}`}
    >
      <ul className="space-y-1">
        {[...posts].map(([why, n]) => (
          <li key={why} className="break-words [overflow-wrap:anywhere]">
            {posts.size > 1 ? `${countWords(n, 'post')}: ` : ''}
            {why}
          </li>
        ))}
      </ul>
      {running ? null : (
        <div className="mt-2 space-y-2">
          <p>Neither the answer nor the table has anything from them.</p>
          {a.readerRefused ? (
            <p className="break-words [overflow-wrap:anywhere]">
              To use another reader model than <span className="font-mono">{a.reader}</span>, choose “Ask again with changes” above: the form is
              filled in, and the model is under “More”.
            </p>
          ) : null}
          {missing.some((p) => p.halves) ? <p>Posts whose answer was too long are read in halves.</p> : null}
          {missing.some((p) => p.single) ? (
            <p>
              The answer about a single post was too long as well, and it may be again. Another reader model may manage it: choose “Ask again with
              changes” above.
            </p>
          ) : null}
          <Button variant={a.readerRefused ? 'secondary' : 'primary'} size="sm" onClick={onRead} loading={busy} icon={<BookOpen className="h-3.5 w-3.5" />}>
            Read the missing parts{cost === undefined ? '' : ` · ${costWords(cost?.costUsd ?? null, cost?.costHighUsd ?? null)}`}
          </Button>
          <p className="text-[12.5px]">
            Only these posts are asked about, then the answer is written{a.answer ? ' again' : ''} from all findings, whose numbers can change.
          </p>
        </div>
      )}
    </Callout>
  );
}
