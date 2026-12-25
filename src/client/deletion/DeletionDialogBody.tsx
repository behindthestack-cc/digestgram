// What the dialog asks with: everything the deletion removes, as the server listed it.

import React from 'react';
import { Callout, formatDateTime, formatNumber } from '../ui';
import { selectionName } from '../names';
import { countWords, shortened } from '../../shared/words';
import { mergedName } from '../../shared/merge';
import { NAME_CHARS } from '../madeFrom/ResultName';
import { InUse } from './InUse';
import type { Deletion } from '../../shared/deletion';
import type { MadeFromIt } from '../../shared/madeFrom';
import { modelTextDirection, type Direction } from '../../shared/textDirection';

/** The heading of the dialog. A question can be long, and what will be deleted has to stay in sight. */
export function DeletionTitle({ word, name }: { word: string; name?: string | null }) {
  const short = name ? shortened(name, NAME_CHARS) : '';
  return (
    <h2 className="text-[15px] font-semibold break-words">
      Delete this {word}
      {short ? (
        <>
          : <bdi>{short}</bdi>
        </>
      ) : null}
      {/* A question ends with its own mark. */}
      {/[?؟]\s*$/.test(short) ? null : '?'}
    </h2>
  );
}

function Items({ items }: { items: { key: string; name: string; note?: string; dir?: Direction }[] }) {
  return (
    <ul className="mt-1 list-disc space-y-0.5 pl-5">
      {items.map((i) => (
        <li key={i.key} className="break-words">
          <bdi dir={i.dir}>{i.name}</bdi>
          {i.note ? ` (${i.note})` : null}
        </li>
      ))}
    </ul>
  );
}

/** What was made from what goes and stays behind (#113). */
function BuiltOn({ items }: { items?: MadeFromIt[] }) {
  if (!items?.length) return null;
  const selections = items.filter((i) => i.kind === 'selection').length;
  const questions = items.length - selections;
  const what = [selections ? countWords(selections, 'selection') : '', questions ? countWords(questions, 'question') : ''].filter(Boolean).join(' and ');
  return (
    <div>
      <p>
        {what} {items.length === 1 ? 'was made from it. It stays' : 'were made from it. They stay'}, and will say that it was deleted:
      </p>
      <Items items={items.map((i) => ({ key: i.id, name: shortened(i.name, NAME_CHARS), note: i.kind === 'selection' ? 'selection' : 'question' }))} />
    </div>
  );
}

/** The refreshes of it and the analyses that took its findings over stay (#161); of written answers, some go (#164). */
function Continued({ list }: { list: Deletion['list'] }) {
  const { refreshes, tookOver, changeAnswers, comparedWith, kind } = list;
  const one = refreshes === 1;
  return (
    <>
      {refreshes ? (
        <p>
          {one ? '1 refresh of it stays' : `${formatNumber(refreshes)} refreshes of it stay`}
          {kind === 'collection'
            ? `, and ${one ? 'its' : 'their'} line goes on. ${one ? 'It keeps this one’s name and says' : 'They keep this one’s name and say'} that it was deleted.`
            : ` in ${one ? 'its' : 'their'} line.`}
        </p>
      ) : null}
      {tookOver ? (
        <p>
          {tookOver === 1 ? '1 analysis' : `${formatNumber(tookOver)} analyses`} took findings over from {kind === 'analysis' ? 'it' : 'its questions'}.{' '}
          {tookOver === 1 ? 'It keeps' : 'They keep'} them, with their quotes.
        </p>
      ) : null}
      {changeAnswers ? (
        <p>{changeAnswers === 1 ? '1 written answer to what changed is' : `${formatNumber(changeAnswers)} written answers to what changed are`} deleted too.</p>
      ) : null}
      {comparedWith ? (
        <p>
          {comparedWith === 1 ? '1 written answer to what changed was' : `${formatNumber(comparedWith)} written answers to what changed were`} compared with{' '}
          {kind === 'analysis' ? 'it' : 'its questions'}. {comparedWith === 1 ? 'It stays, and says' : 'They stay, and say'} that the earlier one was deleted.
        </p>
      ) : null}
    </>
  );
}

const TrialsGo = ({ trials }: { trials: number }) => (
  <p>{trials === 1 ? '1 trial of a question is' : `${formatNumber(trials)} trials of questions are`} deleted too.</p>
);

/** The analyses that read a comment set stay (#125): what they keep, what they lose, and how to be rid of the quotes. */
function QuotedBy({ analyses }: { analyses: { id: string; question: string }[] }) {
  const one = analyses.length === 1;
  return (
    <div>
      <p>
        {one ? '1 analysis quotes from it; its quotes stay.' : `${formatNumber(analyses.length)} analyses quote from it; their quotes stay.`} Without the
        comments, posts that weren’t read can’t be read any more, the answer can’t be written anew, and the comment around a quote isn’t shown. To get rid
        of the quotes, delete {one ? 'the analysis' : 'the analyses'}:
      </p>
      <Items items={analyses.map((a) => ({ key: a.id, name: shortened(a.question, NAME_CHARS) }))} />
    </div>
  );
}

export function DeletionDialogBody({ deletion: { list, inUse } }: { deletion: Deletion }) {
  if (inUse) return <InUse job={inUse} />;
  const selections = list.selections.map((s) => ({ key: s.id, name: selectionName(s), note: formatDateTime(s.createdAt) }));
  const runs = list.runs.length;
  if (list.kind === 'analysis') {
    const written = list.writtenFromIt ?? 0;
    return (
      <div className="space-y-3">
        <p>This deletes the question with its answer and {countWords(list.analyses?.[0]?.findings ?? 0, 'finding')}. The posts and the selection stay.</p>
        {list.trials ? <TrialsGo trials={list.trials} /> : null}
        {written > 0 ? (
          <p>
            {written === 1 ? '1 analysis was written from its findings. It stays' : `${formatNumber(written)} analyses were written from its findings. They stay`}, and{' '}
            {written === 1 ? 'says' : 'say'} that this one was deleted.
          </p>
        ) : null}
        <Continued list={list} />
        <BuiltOn items={list.builtOn} />
        <p className="text-muted">
          {runs === 1 ? '1 run stays' : `${formatNumber(runs)} runs stay`} in the list of runs, with numbers and log. This can't be undone.
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {list.kind === 'comment_set' ? (
        <>
          <p>This deletes the comments of this set and, where no other set holds a comment of theirs, their commenters. The posts and the selection stay.</p>
          {list.quotedBy ? <QuotedBy analyses={list.quotedBy} /> : null}
        </>
      ) : list.kind === 'project' ? (
        <>
          <p>
            {list.collections
              ? `This deletes the project with its ${countWords(list.collections, 'collection')}, ${countWords(list.posts, 'post')} and ${selections.length > 0 ? 'every selection:' : 'no selection.'}`
              : 'This deletes the project. It has no collection.'}
          </p>
          <Items items={selections} />
        </>
      ) : list.kind === 'collection' ? (
        <>
          <p>
            This deletes the collection with its {countWords(list.posts, 'post')} and its channels
            {selections.length > 0 ? ', and every selection of it:' : '. It has no selection.'}
          </p>
          <Items items={selections} />
          <p>To have these posts again, the channels would have to be read again, and posts deleted on Telegram meanwhile would be missing.</p>
        </>
      ) : (
        <>
          <p>
            This deletes the selection: {list.chosenFromFindings
              ? 'which posts were chosen from findings'
              : list.combinedSelection
                ? 'which posts were in the combination, and what both sides said of them'
                : list.comparisonGroup
                  ? 'which posts of the comparison it holds'
                : 'which posts it kept, which it dropped, and why'}.
            The posts stay in the collection.
          </p>
          {list.chosenFromFindings || list.combinedSelection || list.comparisonGroup ? null : (
            <p>
              Jev’s answers go with it. A later selection that needs them has to ask Jev again, which costs money, unless another selection
              holds the same answers.
            </p>
          )}
          {list.onlyChosenStay ? (
            <Callout tone="warn" title="It is the only selection that was made with criteria">
              {list.someCombinedStay ? 'The others were chosen from findings, combined or made of a comparison' : 'The others were chosen from findings'}, and those have no criteria to change. Without this one, the collection can’t be filtered again.
            </Callout>
          ) : null}
          {list.otherSelections === 0 && !list.chosenFromFindings && !list.combinedSelection && !list.comparisonGroup ? (
            <Callout tone="warn" title="It is the only selection of its collection">
              A new selection is always made from an existing one. Without this one, the collection can still be read and searched, but not
              filtered again.
            </Callout>
          ) : null}
        </>
      )}
      {list.kind !== 'comment_set' && list.commentSets?.length ? (
        <div>
          <p>These comment sets are deleted too, with their comments:</p>
          <Items items={list.commentSets.map((c) => ({ key: c.id, name: formatDateTime(c.createdAt), note: countWords(c.comments, 'comment') }))} />
        </div>
      ) : null}
      {list.kind === 'comment_set' ? null : list.digests.length > 0 ? (
        <div>
          <p>These digests are deleted too:</p>
          <Items items={list.digests.map((d) => ({ key: d.id, name: d.title, dir: modelTextDirection(d.title) }))} />
        </div>
      ) : (
        <p>There is no digest of it.</p>
      )}
      {list.analyses?.length ? (
        <div>
          <p>These questions are deleted too, with their findings:</p>
          <Items items={list.analyses.map((a) => ({ key: a.id, name: shortened(a.question, NAME_CHARS), note: countWords(a.findings, 'finding') }))} />
        </div>
      ) : null}
      {list.trials ? <TrialsGo trials={list.trials} /> : null}
      {list.scopeChecks ? <p>{list.scopeChecks === 1 ? '1 scope check is' : `${formatNumber(list.scopeChecks)} scope checks are`} deleted too.</p> : null}
      {list.mergedInto?.length ? (
        <div>
          <p>
            {countWords(list.mergedInto.length, 'merged collection')}{' '}
            {list.mergedInto.length === 1 ? 'was made from it. It stays' : 'were made from it. They stay'} whole, and will say that it was deleted:
          </p>
          <Items items={list.mergedInto.map((m) => ({ key: m.id, name: shortened(mergedName(m.names), NAME_CHARS) }))} />
        </div>
      ) : null}
      <Continued list={list} />
      <BuiltOn items={list.builtOn} />
      {list.kind === 'project' ? (
        <p className="text-muted">
          {runs > 0 ? `Its ${countWords(runs, 'run')} ${runs === 1 ? 'is' : 'are'} deleted too, with numbers and log. ` : null}
          This can't be undone.
        </p>
      ) : (
        <p className="text-muted">
          {runs === 1 ? '1 run stays' : `${formatNumber(runs)} runs stay`} in the list of runs, with numbers and log, and{' '}
          {runs === 1 ? 'says' : 'say'} that the result was deleted. This can't be undone.
        </p>
      )}
    </div>
  );
}
