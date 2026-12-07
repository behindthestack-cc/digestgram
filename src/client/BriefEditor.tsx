import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Save, Trash2, X } from 'lucide-react';
import type { ProjectBrief } from '../shared/types';
import { briefFilterRules, briefInNewShape, briefToSave } from '../shared/brief';
import { checkBrief } from '../shared/briefCheck';
import { Button, Input, SectionTitle, Textarea } from './ui';

/** Move the item at `index` by `by` places; out-of-range moves leave the list as it is. */
function move<T>(list: T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
}

/** An editable list of single-line texts; `reorder` adds up/down buttons. */
function TextList({
  title,
  noun,
  items,
  onChange,
  reorder,
}: {
  title: string;
  noun: string;
  items: string[];
  onChange: (items: string[]) => void;
  reorder?: boolean;
}) {
  return (
    <div>
      <SectionTitle>{title}</SectionTitle>
      <ol className="space-y-1.5">
        {items.map((item, i) => (
          <li key={i} className="flex items-center gap-1.5">
            {reorder ? <span className="w-5 text-right text-[12.5px] text-muted">{i + 1}.</span> : null}
            <Input
              aria-label={`${noun} ${i + 1}`}
              value={item}
              onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))}
            />
            {reorder ? (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Move ${noun} up`}
                  disabled={i === 0}
                  onClick={() => onChange(move(items, i, -1))}
                  icon={<ArrowUp className="h-3.5 w-3.5" />}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Move ${noun} down`}
                  disabled={i === items.length - 1}
                  onClick={() => onChange(move(items, i, 1))}
                  icon={<ArrowDown className="h-3.5 w-3.5" />}
                />
              </>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Remove ${noun}`}
              onClick={() => onChange(items.filter((_, j) => j !== i))}
              icon={<Trash2 className="h-3.5 w-3.5" />}
            />
          </li>
        ))}
      </ol>
      <Button size="sm" variant="ghost" onClick={() => onChange([...items, ''])} icon={<Plus className="h-3.5 w-3.5" />}>
        Add {noun}
      </Button>
    </div>
  );
}

function Chips({ items, onChange }: { items: string[]; onChange: (items: string[]) => void }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const word = draft.trim();
    if (word && !items.includes(word)) onChange([...items, word]);
    setDraft('');
  };
  return (
    <div>
      <SectionTitle>Keywords</SectionTitle>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {items.map((k) => (
          <span key={k} className="inline-flex items-center gap-1 rounded border border-rule bg-[#f7f5ef] px-2 py-1 text-[12.5px] text-ink">
            <span>{k}</span>
            <button
              type="button"
              aria-label={`Remove keyword ${k}`}
              className="cursor-pointer text-muted hover:text-accent"
              onClick={() => onChange(items.filter((x) => x !== k))}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-1.5">
        <Input
          aria-label="New keyword"
          placeholder="Add a keyword"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
        />
        <Button size="sm" variant="ghost" onClick={add} icon={<Plus className="h-3.5 w-3.5" />}>
          Add keyword
        </Button>
      </div>
    </div>
  );
}

/**
 * The Project page's "Edit brief" mode. It edits the brief's fields and saves the whole brief
 * in the new shape (ADR 0001, ADR 0002): an old brief's exclusions become filter rules. The
 * description and the answers are shown read-only and collapsed. The brief check runs on the
 * brief as edited and its warnings show live; they never block saving. `warnings` adds extra
 * ones from the caller.
 */
export function BriefEditor({
  brief,
  onSave,
  onCancel,
  saving,
  warnings = [],
  language = 'auto',
}: {
  brief: ProjectBrief;
  onSave: (brief: ProjectBrief) => void;
  onCancel?: () => void;
  saving?: boolean;
  warnings?: string[];
  /** The project's digest language, for the brief check. */
  language?: string;
}) {
  const [topicStatement, setTopicStatement] = useState(brief.topicStatement);
  const [sourceNote, setSourceNote] = useState(brief.sourceNote ?? '');
  const [coverage, setCoverage] = useState(brief.coverage ?? []);
  const [sections, setSections] = useState(brief.sections ?? []);
  const [filterRules, setFilterRules] = useState(briefFilterRules(brief));
  const [keywords, setKeywords] = useState(brief.keywords);

  const edited: ProjectBrief = { ...brief, topicStatement, sourceNote, coverage, sections, filterRules, keywords };
  // An old brief without sections keeps the config's sections: it gets no section count until sections are added.
  const checked = briefInNewShape({ ...edited, sections: brief.sections === undefined && sections.length === 0 ? undefined : sections });
  const shown = [...checkBrief(checked, language), ...warnings];
  const save = () => onSave(briefToSave(edited));

  return (
    <div className="space-y-4">
      <div>
        <SectionTitle>Topic statement</SectionTitle>
        <Textarea
          aria-label="Topic statement"
          className="min-h-[60px]"
          value={topicStatement}
          onChange={(e) => setTopicStatement(e.target.value)}
        />
      </div>
      <TextList title="Coverage" noun="coverage topic" items={coverage} onChange={setCoverage} reorder />
      <TextList title="Sections" noun="section" items={sections} onChange={setSections} reorder />
      <TextList title="Filter rules" noun="filter rule" items={filterRules} onChange={setFilterRules} />
      <div>
        <SectionTitle>Source note</SectionTitle>
        <Textarea
          aria-label="Source note"
          className="min-h-[60px]"
          value={sourceNote}
          onChange={(e) => setSourceNote(e.target.value)}
        />
      </div>
      <Chips items={keywords} onChange={setKeywords} />

      <div data-brief-warnings="" aria-live="polite">
        {shown.length > 0 ? (
          <ul className="list-disc pl-4 text-[13px] text-warn">
            {shown.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        ) : null}
      </div>

      <details>
        <summary className="cursor-pointer text-[13px] font-medium text-ink">Your description and answers (read-only)</summary>
        <div className="mt-2 space-y-3 text-[13.5px] text-ink/90">
          <p className="whitespace-pre-wrap">{brief.description || '—'}</p>
          <dl className="space-y-2">
            {brief.answers.map((a) => (
              <div key={a.questionId}>
                <dt className="text-muted">{a.question}</dt>
                <dd>{a.answer}</dd>
              </div>
            ))}
          </dl>
        </div>
      </details>

      <div className="flex gap-2">
        <Button variant="primary" loading={saving} onClick={save} icon={<Save className="h-4 w-4" />}>
          Save brief
        </Button>
        {onCancel ? (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
    </div>
  );
}
