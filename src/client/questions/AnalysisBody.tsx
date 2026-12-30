// What a question's page shows. What wasn't read comes before anything that was found.

import React, { useEffect, useMemo, useState } from 'react';
import { Ban, BookOpen } from 'lucide-react';
import { Button, Callout, Card, formatDateTime, formatNumber } from '../ui';
import { SaveAsPrompt } from './SaveAsPrompt';
import { ExportButton } from '../export/ExportButton';
import { Findings, isDated } from './Findings';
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
import { OriginTable } from './OriginTable';
import { TakenOverNote } from '../refresh/TakenOverNote';
import { Counts } from './Counts';
import { NewsSection, sectionId } from '../findingNews/NewsSection';
import { NewsLine } from '../findingNews/NewsLine';
import { NewsFilter, newsColumn } from '../findingNews/NewsFilter';
import { useNews } from '../findingNews/useNews';
import { RunLog } from '../runs/RunLog';
import { costWords } from './EstimateStart';
import { costSentence } from '../digests/LengthPicker';
import { countWords } from '../../shared/words';
import {
  commentsSentence,
  COMMENTS_DELETED,
  MISSING_PARTS_GONE,
  NOT_COUNTABLE,
  countSentence,
  estimatedWords,
  excludedSinceSentence,
  takenBackSentence,
  NO_POST_READ_AGAIN,
  onlyPostsWords,
  promptDetails,
  TAKEN_OVER_FROM,
  UNREAD_CONSEQUENCE,
  unreadOf,
  unverifiedSentence,
} from '../../shared/analysisWords';
import { ANSWER_BEFORE_DAYS, dayMarkSentence, holdsDays, isDayMarked, writtenBeforeDays } from '../../shared/dayMark';
import type { CostRange } from '../../shared/questionForm';
import { unverifiedWarning, type Warning } from '../../shared/warnings';
import { Warnings } from '../warnings/Warnings';
import type { ChoiceRequest } from '../../shared/findingChoice';
import type { AnalysisView, FindingView } from '../../shared/questions';
import type { NewsView } from '../../shared/findingNews';
import type { RunEvent, RunSummary } from '../../shared/types';
import { modelName, onSubscription, priceWords } from '../../shared/subscription';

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
  gap = null,
  check = null,
}: {
  /** Why posts may be missing from what it was made from (#116). */
  gap?: Warning | null;
  /** What the scope check of the question says, under the header. */
  check?: React.ReactNode;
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
  const news = useNews(a);
  const running = a.status === 'running';
  const writingNow = running && (run?.phase === 'reconcile' || run?.stats.writingOnly === true);
  const takenBack = a.takenBackSince ?? 0;
  const daysMarked = findings.filter(isDayMarked).length;
  const beforeDays = writtenBeforeDays(a.answer, findings);
  // Those who wrote the comments can't be counted once they are deleted, so no answer is written anew.
  const uncountable = !!a.comments?.deleted && findings.some((f) => f.comment);
  const idPrefix = stacked ? `${a.id}-` : '';
  // While it reads, the share is of a part of the posts only.
  const manyUnverified = running ? null : unverifiedWarning(a);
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
            {onlyPostsWords(a.only.posts, a.comments?.onlyOf)}<CitedBy only={a.only} />.
          </p>
        ) : null}
        <MadeFromItList items={a.madeFromIt} className="mt-1" />
        {a.madeFrom ? (
          <p className="mt-1 text-[12.5px] text-muted">
            {TAKEN_OVER_FROM}
            {a.madeFrom.deleted ? (
              'an analysis, which was deleted.'
            ) : (
              <>
                <a className="text-accent underline" href={`#/analysis/${a.madeFrom.id}`}>
                  the analysis of {formatDateTime(a.madeFrom.createdAt)}
                </a>
                . {NO_POST_READ_AGAIN}
              </>
            )}
          </p>
        ) : null}
        {a.prompt ? (
          <p className="mt-1 text-[12.5px] break-words text-muted [overflow-wrap:anywhere]">
            Prompt: <bdi className="text-ink">{a.prompt.name}</bdi>
            {promptDetails(a.prompt, formatDateTime)}
          </p>
        ) : null}
        <div className="mt-2 space-y-2">
          <p>
            <a className="text-[13px] text-accent underline" href={`#/selection/${a.selectionId}/ask?from=${a.id}`}>
              Ask again with changes
            </a>
          </p>
          <ExportButton of="analyses" id={a.id} since={news?.news?.since.id} />
          <SaveAsPrompt what={() => ({ fromAnalysis: a.id })} />
        </div>
      </header>

      <Warnings warnings={gap ? [gap] : []} selectionId={a.selectionId} />
      {check}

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

      {/* Not beside another analysis, where each column is short of room and a line would stand twice. */}
      {news && !running && !stacked ? <NewsLine view={news.news} sectionId={sectionId(idPrefix)} /> : null}

      <div className="space-y-2">
        <p className="text-[14px] text-ink">{countSentence(a)}</p>
        {a.comments ? (
          <p className="text-[13.5px] text-ink">
            {commentsSentence(a.comments)}
            {a.comments.deleted ? ` ${COMMENTS_DELETED}` : ''}
          </p>
        ) : null}
        <p className="text-[12.5px] break-words text-muted">
          Read by the model <span className="font-mono [overflow-wrap:anywhere]">{modelName(a.reader)}</span>
          {a.answer?.model ? (
            <>
              {' '}
              · answer by <span className="font-mono [overflow-wrap:anywhere]">{modelName(a.answer.model)}</span>
            </>
          ) : null}{' '}
          · in {a.language}
          {run ? ` · cost ${priceWords(a.costUsd, a.subscriptionTokens)}${estimatedWords(a)}` : ''}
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

      {a.takenOver ? <TakenOverNote analysis={a} /> : null}
      {a.answer && (a.excludedSince > 0 || takenBack > 0 || beforeDays) ? (
        <Callout tone="warn">
          {beforeDays ? <p className="mb-2">{ANSWER_BEFORE_DAYS}</p> : null}
          {a.excludedSince > 0 ? <p className="mb-2">{excludedSinceSentence(a.excludedSince)}</p> : null}
          {takenBack > 0 ? <p className="mb-2">{takenBackSentence(takenBack)}</p> : null}
          {uncountable ? (
            <p>{NOT_COUNTABLE}</p>
          ) : (
            <>
              <Button size="sm" onClick={onRewrite} loading={rewriting}>
                Write the answer again
              </Button>
              <span className="ms-2 text-[12.5px]">
                A new analysis; this one stays as it is. No post is read again
                {rewriteCost === undefined ? '' : `; ${answerCostWords(rewriteCost)}`}.
              </span>
            </>
          )}
        </Callout>
      ) : null}

      {a.answer ? <AnswerCard analysis={a} idPrefix={idPrefix} dated={findings.some(isDated)} findings={findings} /> : running || a.postsRead === 0 ? null : uncountable ? (
        <Callout tone="warn" title="The answer isn’t written">
          {NOT_COUNTABLE}
        </Callout>
      ) : (
        <MissingAnswer run={run} writing={writing} onWrite={onWrite} />
      )}

      {manyUnverified ? (
        <Warnings warnings={[manyUnverified]} />
      ) : a.unverified > 0 ? (
        <Callout tone="warn">{unverifiedSentence(a.unverified, !!a.comments)}</Callout>
      ) : null}

      {daysMarked > 0 ? <Callout tone="warn">{dayMarkSentence(findings, a.answer?.daysChecked === true)}</Callout> : null}

      {news ? <NewsSection analysisId={a.id} language={a.language} idPrefix={idPrefix} stacked={stacked} news={news} /> : null}

      <OriginTable analysis={a} findings={findings} />

      <Counts language={a.language} columns={a.columns} findings={findings} names={a.answer?.names} withComments={!!a.comments} comments={a.comments} />

      {findings.length > 0 ? (
        <Table
          analysis={a}
          findings={findings}
          focus={focus}
          news={news?.news && !news.news.notCompared ? news.news : undefined}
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
  news,
}: {
  news?: NewsView;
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
  const group = view.news ?? '';
  // The filter is made anew at every render; what it says is what has to be computed again.
  const asked = JSON.stringify([filter, sort]);
  const among = useMemo(() => (news && group ? findings.filter((f) => news.marks[f.number]?.group === group) : findings), [findings, news, group]);
  const { shown, facets } = useMemo(
    () => ({ shown: sortFindings(filterFindings(among, filter, a.columns, names), sort), facets: facetsOf(among, filter, a.columns, names) }),
    [among, asked, a.columns, names],
  );
  const [columnView, setColumnView] = useState(() => readColumnView(a.id));
  const [open, setOpen] = useState<number | null>(null);
  /** The findings excluded together a moment ago, to take back. */
  const [bulk, setBulk] = useState<number[] | null>(null);
  useEffect(() => setBulk(null), [asked, group]);
  const [marked, setMarked] = useState<ReadonlySet<number>>(new Set());
  const mark = (id: number, on: boolean) =>
    setMarked((old) => {
      const next = new Set(old);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const filtered = isFiltered(filter) || Boolean(news && group);
  // The server refuses it while a job runs: numbers move while posts are read, and an answer being written has its findings already.
  const changeable = a.status !== 'running';
  const excludable = filtered && changeable ? shown.filter((f) => !f.excluded) : [];
  const opened = open === null ? undefined : findings.find((f) => f.number === open);
  return (
    <div className="space-y-3">
      {news ? <NewsFilter view={news} value={group} onChange={(g) => view.onNews?.(g)} /> : null}
      <FindingFilters
        columns={a.columns}
        language={a.language}
        origins={a.origins?.names}
        days={holdsDays(findings)}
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
              <button type="button" className="cursor-pointer text-accent underline" onClick={() => (view.onNews?.(''), view.onChange(NO_FILTER, sort))}>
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
          among={among === findings ? undefined : among}
          busy={choosing}
          onChoose={onChoose}
          onClear={() => setMarked(new Set())}
        />
      ) : null}
      {shown.length > 0 ? (
        <Findings
          // A new filter or order starts at the top again.
          key={`${asked}${group}`}
          columns={a.columns}
          language={a.language}
          origins={a.origins?.names}
          withComments={!!a.comments}
          shownColumns={columnsShown(a.columns.length, columnView)}
          findings={shown}
          names={names}
          marks={news ? newsColumn(a.id, news) : undefined}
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

/** What writing the answer again costs, as a part of a sentence. */
function answerCostWords(cost: CostRange | null): string {
  if (!cost || cost.costUsd === null || cost.costHighUsd === null) return 'the price isn’t known';
  return costSentence(cost, 'the answer');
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
  const unread = unreadOf(a);
  if (!unread) return null;
  const missing = unread.parts;
  return (
    <Callout tone="bad" title={unread.title}>
      <ul className="space-y-1">
        {unread.reasons.map(([why, n]) => (
          <li key={why} className="break-words [overflow-wrap:anywhere]">
            {unread.reasons.length > 1 ? `${countWords(n, 'post')}: ` : ''}
            {why}
          </li>
        ))}
      </ul>
      {running ? null : (
        <div className="mt-2 space-y-2">
          <p>{UNREAD_CONSEQUENCE}</p>
          {a.comments?.deleted ? <p>{MISSING_PARTS_GONE}</p> : null}
          {a.readerRefused && !a.comments?.deleted ? (
            <p className="break-words [overflow-wrap:anywhere]">
              To use another reader model than <span className="font-mono">{modelName(a.reader)}</span>,{' '}
              {onSubscription(a.reader)
                ? 'choose one in Settings, then “Ask again with changes” above.'
                : 'choose “Ask again with changes” above: the form is filled in, and the model is under “More”.'}
            </p>
          ) : null}
          {missing.some((p) => p.halves) ? <p>Posts whose answer was too long are read in halves.</p> : null}
          {missing.some((p) => p.single) ? (
            <p>
              The answer about a single post was too long as well, and it may be again. Another reader model may manage it: choose “Ask again with
              changes” above.
            </p>
          ) : null}
          {a.comments?.deleted ? null : (
            <>
              <Button variant={a.readerRefused ? 'secondary' : 'primary'} size="sm" className="max-w-full text-left whitespace-normal!" onClick={onRead} loading={busy} icon={<BookOpen className="h-3.5 w-3.5" />}>
                Read the missing parts{cost === undefined ? '' : ` · ${costWords(cost?.costUsd ?? null, cost?.costHighUsd ?? null, cost ?? {})}`}
              </Button>
              <p className="text-[12.5px]">
                Only these posts are asked about, then the answer is written{a.answer ? ' again' : ''} from all findings, whose numbers can change.
              </p>
            </>
          )}
        </div>
      )}
    </Callout>
  );
}
