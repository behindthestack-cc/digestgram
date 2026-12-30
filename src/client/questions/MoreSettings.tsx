// What someone who wants every value can change: the instructions, the models and the size of a
// part. A value that differs from the default is named while this is closed.

import React from 'react';
import { RotateCcw } from 'lucide-react';
import { askedInstead, useClaudeName } from '../claudeModels';
import { Button, Field, Input, Select, Textarea, formatNumber } from '../ui';
import { MAX_INSTRUCTIONS, type AnswerStage, type ByRole, type QuestionFormData, type Role } from '../../shared/questionForm';
import { changedUnderMore, drawProblem, partCharsProblem, type FormState } from './draft';

/** The endpoint's chat models; `loading` until the list is there, null when it can't be had. */
export type ModelList = { id: string; name: string }[] | 'loading' | null;

const ROLES: { key: Role; owner: string; does: string }[] = [
  { key: 'reader', owner: 'Readers’', does: 'Each reader gets one part of the posts and notes what they say.' },
  { key: 'reconciler', owner: 'Reconciler’s', does: 'The reconciler writes the answer from what the readers found.' },
];

/** When the reconciler gets which fixed text, in the order of its requests. */
const ANSWER_STAGES: [AnswerStage, string][] = [
  ['group', 'To group findings that say the same'],
  ['names', 'To put spellings of a name together'],
  ['merge', 'To compare groups made by different requests'],
  ['check', 'To check every group before it is counted (sent without your instructions)'],
  ['write', 'To write the answer from the groups'],
];

function Problem({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="text-[12.5px] text-bad">
      {text}
    </p>
  ) : null;
}

function FixedText({ children }: { children: string }) {
  return (
    <pre className="mt-1 max-h-48 overflow-y-auto rounded-md border border-rule bg-[#f7f5ef] p-3 font-mono text-[11.5px] leading-relaxed break-words whitespace-pre-wrap text-muted">
      {children}
    </pre>
  );
}

/** The roles whose chosen model the endpoint no longer lists. */
export const missingModels = (models: ModelList, state: FormState, replaced: boolean): string[] =>
  !replaced && Array.isArray(models) && models.length > 0 ? ROLES.map((r) => state.models[r.key]).filter((m) => !models.some((x) => x.id === m)) : [];

/** The endpoint's models, and before them the chosen and the usual one where it doesn't list them. */
const offered = (listed: { id: string; name: string }[], chosen: string, usual: string): { id: string; name: string }[] => [
  ...[...new Set([chosen, usual])].filter((id) => !listed.some((m) => m.id === id)).map((id) => ({ id, name: id })),
  ...listed,
];

function modelHint(claudeAsked: string | null, models: ModelList): string | undefined {
  if (claudeAsked) return askedInstead(claudeAsked);
  return models === null ? 'The list of models couldn’t be loaded, so no other can be chosen.' : undefined;
}

export function MoreSettings({
  state,
  data,
  models,
  onChange,
  originals = data.defaults.instructions,
  trial = true,
}: {
  state: FormState;
  data: QuestionFormData;
  models: ModelList;
  onChange: (patch: Partial<FormState>) => void;
  /** The instructions that “Back to the original” gives: a chosen prompt's, or the usual ones. */
  originals?: ByRole;
  /** Whether the form has a trial; a prompt's own form has none. */
  trial?: boolean;
}) {
  const claudeAsked = useClaudeName();
  const changed = changedUnderMore(state, data, originals);
  const listed = Array.isArray(models) ? models : [];
  return (
    <details className="border-t border-rule pt-3">
      <summary className="cursor-pointer text-[13px] font-medium break-words text-accent">
        More: instructions, models, part size{changed.length > 0 ? ` · changed: ${changed.join(', ')}` : ''}
      </summary>
      <div className="mt-4 space-y-5">
        {ROLES.map(({ key, owner, does }) => (
          <section key={key} className="space-y-3">
            <Field label={`${owner} instructions`} hint={does}>
              <Textarea
                dir="auto"
                className="min-h-[140px]"
                maxLength={MAX_INSTRUCTIONS}
                value={state.instructions[key]}
                onChange={(e) => onChange({ instructions: { ...state.instructions, [key]: e.target.value } })}
              />
            </Field>
            {state.instructions[key] !== originals[key] ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                icon={<RotateCcw className="h-3.5 w-3.5" />}
                onClick={() => onChange({ instructions: { ...state.instructions, [key]: originals[key] } })}
              >
                Back to the original
              </Button>
            ) : null}
            <div className="space-y-1">
              <p className="text-[12.5px] text-muted">Always added after them, so that the answer can be read. It can’t be edited.{state.comments ? ' With comments, rules about them are added too.' : ''}</p>
              {key === 'reader' ? (
                <FixedText>{data.defaults.fixed.reader}</FixedText>
              ) : (
                ANSWER_STAGES.map(([stage, when]) => (
                  <details key={stage}>
                    <summary className="cursor-pointer text-[12.5px] text-ink">{when}</summary>
                    <FixedText>{data.defaults.fixed.reconciler[stage]}</FixedText>
                  </details>
                ))
              )}
            </div>
            <Field label={`${owner} model`} hint={modelHint(claudeAsked(key), models)}>
              <Select
                value={state.models[key]}
                disabled={claudeAsked(key) !== null}
                onChange={(e) => onChange({ models: { ...state.models, [key]: e.target.value } })}
              >
                {offered(listed, state.models[key], data.defaults.models[key]).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.id === data.defaults.models[key] ? ' (usual)' : ''}
                  </option>
                ))}
              </Select>
            </Field>
          </section>
        ))}
        <Field
          label="Part size, in characters"
          hint={`Smaller parts mean more requests and a little more cost, and each reader has less to look through; larger ones the opposite. A part never has more than 100 posts. Usual: ${formatNumber(data.defaults.partChars)}.`}
        >
          <Input inputMode="numeric" value={state.partChars} onChange={(e) => onChange({ partChars: e.target.value })} />
        </Field>
        <Problem text={partCharsProblem(state.partChars)} />
        {trial ? (
          <>
            <Field label="Number of the draw" hint="Which posts a trial reads. The same number gives the same posts.">
              <Input inputMode="numeric" value={state.draw} onChange={(e) => onChange({ draw: e.target.value })} />
            </Field>
            <Problem text={drawProblem(state.draw)} />
          </>
        ) : null}
      </div>
    </details>
  );
}
