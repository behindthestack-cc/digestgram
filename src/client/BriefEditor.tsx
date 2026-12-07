import React, { useState } from 'react';
import { Save } from 'lucide-react';
import type { ProjectBrief } from '../shared/types';
import { briefFilterRules, briefInNewShape, briefToSave } from '../shared/brief';
import { checkBrief } from '../shared/briefCheck';
import { Button, SectionTitle, Textarea } from './ui';
import { BriefWarnings, Chips, TextList } from './BriefFields';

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

      <BriefWarnings warnings={shown} />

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
