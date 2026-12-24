// The form that changes a saved prompt: the fields of the form of a question, without a selection.

import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { Button, Callout, Card, Field, Input, Select, Textarea } from '../ui';
import { columnProblems } from '../../shared/columnCheck';
import { LANGUAGES, LANGUAGE_CODES } from '../../shared/languages';
import { MAX_PROMPT_NAME, type PromptPage } from '../../shared/prompts';
import type { QuestionFormData } from '../../shared/questionForm';
import { MAX_QUESTION_LENGTH } from '../../shared/questions';
import { ColumnEditor, columnOf } from '../questions/ColumnEditor';
import { autoLanguage, bodyOf, partCharsProblem, stateOf, type FormState } from '../questions/draft';
import { MoreSettings, type ModelList } from '../questions/MoreSettings';
import { differsFromSaved, forgetPromptDraft, loadPromptDraft, savePromptDraft, type PromptDraft } from './promptDraft';

export function PromptEditor({
  page,
  onSaved,
  initial,
}: {
  page: PromptPage;
  onSaved: () => void;
  /** Only for tests; what the tab kept, or the saved values, otherwise. */
  initial?: PromptDraft;
}) {
  const data: QuestionFormData = { defaults: page.defaults, from: null };
  const [kept] = useState(() => initial ?? loadPromptDraft(page.prompt, data));
  const [state, setState] = useState<FormState>(() => kept?.state ?? stateOf(page.prompt.values, data));
  const [name, setName] = useState(kept?.name ?? page.prompt.name);
  const unsaved = differsFromSaved(page.prompt, { name, state }, data);
  useEffect(() => savePromptDraft(page.prompt, { name, state }, data), [name, state, page.prompt]);
  const drop = () => {
    forgetPromptDraft(page.prompt.id);
    setState(stateOf(page.prompt.values, data));
    setName(page.prompt.name);
    setNote(null);
  };
  const [models, setModels] = useState<ModelList>('loading');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const change = (patch: Partial<FormState>) => {
    setNote(null);
    setState((s) => ({ ...s, ...patch }));
  };
  /** For a copy, “Back to the original” goes to the supplied wording, not to the app's usual one. */
  const original = (key: 'reader' | 'reconciler'): string => {
    const differs = page.differences.find((d) => d.key === (key === 'reader' ? 'readerInstructions' : 'reconcilerInstructions'));
    return (differs?.original as string | undefined) ?? stateOf(page.prompt.values, data).instructions[key];
  };
  const originals = page.prompt.copiedFrom ? { reader: original('reader'), reconciler: original('reconciler') } : data.defaults.instructions;
  const suppliedQuestion = page.prompt.copiedFrom && (page.differences.find((d) => d.key === 'question')?.original ?? page.prompt.values.question);
  useEffect(() => {
    api.models().then(
      (r) => setModels(r.chat),
      () => setModels(null),
    );
  }, []);

  const save = async () => {
    const wrong = columnProblems(state.columns.map(columnOf)).some(Boolean)
      ? 'Nothing was saved: a column above needs a change.'
      : partCharsProblem(state.partChars);
    if (wrong) return setNote({ tone: 'bad', text: wrong });
    setBusy(true);
    try {
      const { prompt } = await api.changePrompt(page.prompt.id, { name, values: bodyOf(state, data) });
      // As it was stored, without spaces around it: what is typed would still differ and be kept as unsaved.
      setState(stateOf(prompt.values, data));
      setName(prompt.name);
      setNote({ tone: 'ok', text: 'Saved.' });
      onSaved();
    } catch (err) {
      setNote({ tone: 'bad', text: (err as Error).message });
    }
    setBusy(false);
  };

  return (
    <Card className="p-4 sm:p-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="space-y-5"
      >
        <Field label="Name">
          <Input
            dir="auto"
            value={name}
            maxLength={MAX_PROMPT_NAME}
            onChange={(e) => {
              setNote(null);
              setName(e.target.value);
            }}
          />
        </Field>
        <Field label="Question">
          <Textarea dir="auto" value={state.question} maxLength={MAX_QUESTION_LENGTH} onChange={(e) => change({ question: e.target.value })} />
        </Field>
        <div>
          <p className="mb-2 text-[13px] font-medium text-ink">Columns</p>
          <ColumnEditor columns={state.columns} showAll onChange={(columns) => change({ columns })} />
        </div>
        <Field label="Language of the answer and the translations">
          <Select value={state.language} onChange={(e) => change({ language: e.target.value })}>
            <option value="">The project’s</option>
            <option value="auto">{autoLanguage(state.question.trim() === suppliedQuestion)}</option>
            {LANGUAGE_CODES.map((code) => (
              <option key={code} value={code}>
                {LANGUAGES[code].label}
              </option>
            ))}
          </Select>
        </Field>
        <MoreSettings state={state} data={data} models={models} onChange={change} originals={originals} trial={false} />
        {note ? <Callout tone={note.tone}>{note.text}</Callout> : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button type="submit" variant="primary" loading={busy}>
            Save changes
          </Button>
          {unsaved && note?.tone !== 'ok' ? (
            <p role="status" className="text-[12.5px] text-muted">
              Your changes are not saved yet; a copy takes the saved values.{' '}
              <button type="button" className="cursor-pointer text-accent underline" onClick={drop}>
                Drop them
              </button>
            </p>
          ) : null}
        </div>
      </form>
    </Card>
  );
}
