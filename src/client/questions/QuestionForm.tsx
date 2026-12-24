// The form of a question: the question, the language of the translations and the columns.

import React, { useState } from 'react';
import { MessageCircleQuestion } from 'lucide-react';
import { Button, Callout, Field, Select, Textarea } from '../ui';
import { ColumnEditor, columnOf, type ColumnDraft } from './ColumnEditor';
import { LANGUAGES, LANGUAGE_CODES, isLanguageCode } from '../../shared/languages';
import { MAX_QUESTION_LENGTH, UNCLEAR, type AnalysisView, type Column } from '../../shared/questions';

export interface Question {
  question: string;
  columns: Column[];
  language?: string;
}

const draftOf = ({ name, description, type, values }: Column): ColumnDraft => ({
  name,
  description,
  type,
  values: values.filter((v) => v !== UNCLEAR).join('\n'),
});

/** What an analysis was asked, as the form takes it. */
export const questionOf = ({ question, columns, language }: AnalysisView): Question => ({
  question,
  columns,
  language: LANGUAGE_CODES.find((code) => LANGUAGES[code].label === language),
});

export function QuestionForm({
  projectLanguage,
  initial,
  onAsk,
}: {
  initial?: Question;
  /** The project's setting, which the translations follow when none is chosen. */
  projectLanguage: string;
  onAsk: (question: Question) => Promise<void>;
}) {
  const [question, setQuestion] = useState(initial?.question ?? '');
  const [language, setLanguage] = useState(initial?.language ?? '');
  const [columns, setColumns] = useState<ColumnDraft[]>(() => initial?.columns.map(draftOf) ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onAsk({ question, columns: columns.map(columnOf), ...(language ? { language } : {}) });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void ask(e)} className="space-y-4">
      <Field label="Your question">
        <Textarea
          dir="auto"
          value={question}
          maxLength={MAX_QUESTION_LENGTH}
          placeholder="What do the posts say about the new bridge, and who says it?"
          onChange={(e) => setQuestion(e.target.value)}
        />
      </Field>
      <Field label="Language of the translations">
        <Select value={language} onChange={(e) => setLanguage(e.target.value)}>
          <option value="">
            {isLanguageCode(projectLanguage) ? `${LANGUAGES[projectLanguage].label} (the project’s)` : 'As the project is set'}
          </option>
          {LANGUAGE_CODES.map((code) => (
            <option key={code} value={code}>
              {LANGUAGES[code].label}
            </option>
          ))}
        </Select>
      </Field>
      <div>
        <p className="text-[13px] font-medium text-ink">Columns (optional)</p>
        <p className="mt-0.5 mb-2 text-[12.5px] text-muted">
          The table always has the quote, its translation and its post. A column adds one thing to note about every quote.
        </p>
        <ColumnEditor columns={columns} onChange={setColumns} />
      </div>
      {error ? <Callout tone="bad">{error}</Callout> : null}
      <Button type="submit" variant="primary" loading={busy} icon={<MessageCircleQuestion className="h-4 w-4" />}>
        Ask
      </Button>
    </form>
  );
}
