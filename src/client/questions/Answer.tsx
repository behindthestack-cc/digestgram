// The written answer of a question, or what to do when it is missing. Everything a model wrote is
// shown as text; the numbers behind a statement are links to the findings.

import React from 'react';
import { PenLine } from 'lucide-react';
import { Button, Callout, Card, CardHeader, Pill, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import { ANSWER_TRANSLATION_NOTE } from '../../shared/translationNote';
import type { WrittenAnswer } from '../../shared/answers';
import { answerGroups, channelsOf, COUNTED_EXPLANATION, ofOnePerson, saidByWords, statementOfOnePerson, warns, emptyAnswerSentence, GROUPS_HINT, MARKED_EXPLANATION, markOf, missingAnswerReason, restsOnSentence, uncomparedSentence } from '../../shared/analysisWords';
import type { AnalysisView, FindingView } from '../../shared/questions';
import { OriginLines } from './OriginLines';
import type { RunSummary } from '../../shared/types';
import { modelTextDirection } from '../../shared/textDirection';

/** More numbers than this are folded away. */
const SHOWN_REFERENCES = 12;

function References({ analysisId, findings }: { analysisId: string; findings: number[] }) {
  const link = (n: number) => (
    <a
      key={n}
      href={`#/analysis/${analysisId}/${n}`}
      // The page goes to a finding when the address changes; the same number again doesn't change it.
      onClick={() => document.getElementById(`finding-${n}`)?.scrollIntoView({ block: 'center' })}
      aria-label={`Finding ${n}`}
      className="me-1 inline-block text-[12px] text-accent underline tabular-nums"
    >
      [{n}]
    </a>
  );
  if (findings.length <= SHOWN_REFERENCES) return <>{findings.map(link)}</>;
  return (
    <>
      {findings.slice(0, SHOWN_REFERENCES).map(link)}
      <details className="inline">
        <summary className="inline cursor-pointer text-[12px] text-accent underline">and {formatNumber(findings.length - SHOWN_REFERENCES)} more</summary>{' '}
        {findings.slice(SHOWN_REFERENCES).map(link)}
      </details>
    </>
  );
}

/** How many say what a statement about comments rests on; of one person it is marked. In English also beneath a statement from the right. */
const SaidBy = ({ words, onePerson }: { words: string; onePerson: boolean }) => {
  const line = <bdi dir="ltr">{words}</bdi>;
  return onePerson ? <Pill tone="warn" wrap>{line}</Pill> : <span className="block text-[12.5px] text-muted">{line}</span>;
};

/** `dated`: whether findings have days, which the model may have converted. */
export function AnswerCard({ analysis: a, idPrefix = '', dated = false, findings = [] }: { analysis: AnalysisView; idPrefix?: string; dated?: boolean; findings?: FindingView[] }) {
  const answer: WrittenAnswer = a.answer!;
  if (answer.model === null) {
    return <Card className="p-5 text-[14px] text-ink">{emptyAnswerSentence(a)}</Card>;
  }
  const groups = answerGroups(answer);
  const marked = answer.sections.some((section) => section.statements.some(warns));
  const counted = answer.sections.some((section) => section.statements.some((s) => s.counted));
  const restsOn = restsOnSentence(answer);
  const uncompared = uncomparedSentence(answer);
  return (
    <Card>
      <CardHeader title="Answer" subtitle="Written from the verified findings. The numbers in brackets lead to them." />
      <div className="space-y-4 p-5 text-[14px] leading-relaxed break-words text-ink [overflow-wrap:anywhere]">
        {restsOn ? <p className="text-[13px] text-muted">{restsOn}</p> : null}
        {uncompared ? <p className="text-[13px] text-muted">{uncompared}</p> : null}
        {dated ? <p className="text-[13px] text-muted">{ANSWER_TRANSLATION_NOTE}</p> : null}
        {answer.sections.map((section, i) => (
          <section key={i} className="space-y-2">
            {section.title ? (
              <h3 dir={modelTextDirection(section.title, a.language)} className="font-semibold">
                {section.title}
              </h3>
            ) : null}
            {section.statements.map((s, j) => (
              <div key={j} dir={modelTextDirection(s.text, a.language)} id={`${idPrefix}statement-${i}-${j}`}>
                {s.text} <References analysisId={a.id} findings={s.findings} />
                {markOf(s) ? <Pill tone={warns(s) ? 'warn' : 'neutral'}>{markOf(s)}</Pill> : null}
                {s.said ? <SaidBy words={saidByWords(s)!} onePerson={statementOfOnePerson(s.said.comments)} /> : null}
                {a.origins ? <OriginLines origins={a.origins} findings={findings} cited={s.findings} /> : null}
              </div>
            ))}
          </section>
        ))}
        {marked ? (
          <p className="text-[12.5px] text-muted">{MARKED_EXPLANATION}</p>
        ) : null}
        {counted ? <p className="text-[12.5px] text-muted">{COUNTED_EXPLANATION}</p> : null}
        {groups.length > 0 ? (
          <section className="border-t border-rule pt-4">
            <h3 className="font-semibold">Findings that say the same</h3>
            <ul className="mt-2 space-y-3">
              {groups.map((g, i) => (
                <li key={i} id={`${idPrefix}group-${answer.groups.indexOf(g)}`}>
                  <p dir={modelTextDirection(g.text, a.language)}>{g.text}</p>
                  {g.values?.length ? (
                    <p className="text-[13px] text-muted">
                      {g.values.map((v, k) => (
                        <React.Fragment key={v.column}>
                          {k > 0 ? ' · ' : ''}
                          {v.column}: <bdi dir={modelTextDirection(v.values.join(', '), a.language)}>{v.values.join(', ')}</bdi>
                        </React.Fragment>
                      ))}
                    </p>
                  ) : null}
                  <div className="text-[12.5px] text-muted">
                    {ofOnePerson(g) ? <Pill tone="warn" wrap>{channelsOf(g)}</Pill> : channelsOf(g)}
                    {g.forwards > 0 ? ` · ${countWords(g.forwards, 'forwarded post')}` : ''} · <References analysisId={a.id} findings={g.findings} />
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[12.5px] text-muted">{GROUPS_HINT}</p>
          </section>
        ) : null}
      </div>
    </Card>
  );
}

/** `run` is the latest job of the analysis: why it left no answer. */
export function MissingAnswer({ run, writing, onWrite }: { run: RunSummary | null; writing: boolean; onWrite: () => void }) {
  const why = missingAnswerReason(run);
  return (
    <Callout tone="warn" title="The answer isn’t written">
      {why ? <p className="mb-2 break-words [overflow-wrap:anywhere]">{why}</p> : null}
      <p className="mb-3">The findings are kept. Only the model that writes the answer is asked; no post is read again.</p>
      <Button variant="primary" size="sm" onClick={onWrite} loading={writing} icon={<PenLine className="h-3.5 w-3.5" />}>
        Write the answer
      </Button>
    </Callout>
  );
}
