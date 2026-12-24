// The written answer of a question, or what to do when it is missing. Everything a model wrote is
// shown as text; the numbers behind a statement are links to the findings.

import React from 'react';
import { PenLine } from 'lucide-react';
import { Button, Callout, Card, CardHeader, Pill, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import { ANSWER_FAILED, type FindingGroup, type Statement, type WrittenAnswer } from '../../shared/answers';
import type { AnalysisView } from '../../shared/questions';
import type { RunSummary } from '../../shared/types';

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

const markOf = (s: Statement): string | null => (s.findings.length === 0 ? 'no finding named' : s.takenOut > 0 ? 'a finding taken out' : null);

const channelsOf = (g: FindingGroup): string => {
  const channels = countWords(g.channels, 'channel');
  if (g.copying === 0) return channels;
  if (g.texts === 1) return `${channels}, all with the same text`;
  if (g.channels - g.copying + 1 === g.texts) return `${channels}, ${formatNumber(g.copying)} of them the same text`;
  return `${channels}, ${g.copying === g.channels ? 'all' : `${formatNumber(g.copying)} of them`} copying one another`;
};

export function AnswerCard({ analysis: a, idPrefix = '' }: { analysis: AnalysisView; idPrefix?: string }) {
  const answer: WrittenAnswer = a.answer!;
  if (answer.model === null) {
    // Verified findings that no model was asked about: they were excluded when it was to be written.
    if (a.findings > a.unverified) {
      return (
        <Card className="p-5 text-[14px] text-ink">There was nothing to write an answer from: every verified finding had been excluded by hand.</Card>
      );
    }
    return (
      <Card className="p-5 text-[14px] text-ink">
        The readers found nothing about this question{a.unverified > 0 ? ' that could be checked' : ''}
        {a.postsRead === a.posts ? '' : ' in the posts that were read'}.
      </Card>
    );
  }
  const groups = answer.groups.filter((g) => g.findings.length > 1).sort((x, y) => y.channels - x.channels || y.findings.length - x.findings.length);
  const marked = answer.sections.some((section) => section.statements.some((s) => markOf(s)));
  return (
    <Card>
      <CardHeader title="Answer" subtitle="Written from the verified findings. The numbers in brackets lead to them." />
      <div className="space-y-4 p-5 text-[14px] leading-relaxed break-words text-ink [overflow-wrap:anywhere]">
        {answer.sections.map((section, i) => (
          <section key={i} className="space-y-2">
            {section.title ? (
              <h3 dir="auto" className="font-semibold">
                {section.title}
              </h3>
            ) : null}
            {section.statements.map((s, j) => (
              <div key={j} dir="auto" id={`${idPrefix}statement-${i}-${j}`}>
                {s.text} <References analysisId={a.id} findings={s.findings} />
                {markOf(s) ? <Pill tone="warn">{markOf(s)}</Pill> : null}
              </div>
            ))}
          </section>
        ))}
        {marked ? (
          <p className="text-[12.5px] text-muted">
            A statement is marked when it names no finding, or named one that doesn’t exist or isn’t verified. Don’t rely on a marked statement.
          </p>
        ) : null}
        {groups.length > 0 ? (
          <section className="border-t border-rule pt-4">
            <h3 className="font-semibold">Findings that say the same</h3>
            <ul className="mt-2 space-y-3">
              {groups.map((g, i) => (
                <li key={i} id={`${idPrefix}group-${answer.groups.indexOf(g)}`}>
                  <p dir="auto">{g.text}</p>
                  {g.values?.length ? (
                    <p className="text-[13px] text-muted">
                      {g.values.map((v, k) => (
                        <React.Fragment key={v.column}>
                          {k > 0 ? ' · ' : ''}
                          {v.column}: <bdi>{v.values.join(', ')}</bdi>
                        </React.Fragment>
                      ))}
                    </p>
                  ) : null}
                  <div className="text-[12.5px] text-muted">
                    {channelsOf(g)}
                    {g.forwards > 0 ? ` · ${countWords(g.forwards, 'forwarded post')}` : ''} · <References analysisId={a.id} findings={g.findings} />
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[12.5px] text-muted">
              Texts that differ in a few words count as the same. Only the posts of this selection are counted: repeats that the filter dropped
              aren’t among them, and where a forward came from isn’t stored.
            </p>
          </section>
        ) : null}
      </div>
    </Card>
  );
}

/** `run` is the latest job of the analysis: why it left no answer. */
export function MissingAnswer({ run, writing, onWrite }: { run: RunSummary | null; writing: boolean; onWrite: () => void }) {
  const why = run?.status === 'cancelled' ? 'The question was cancelled.' : run?.error?.replace(`${ANSWER_FAILED} `, '');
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
