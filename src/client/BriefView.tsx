import type { ProjectBrief } from '../shared/types';
import { briefFilterRules } from '../shared/brief';
import { InlineList, SectionTitle } from './ui';

/** The Project page's read view of a brief: the fields the editor edits (topic statement, coverage, sections, filter rules, source note and keywords). */
export function BriefView({ brief }: { brief: ProjectBrief }) {
  const filterRules = briefFilterRules(brief);
  const coverage = brief.coverage ?? [];
  const sections = brief.sections ?? [];
  return (
    <>
      <div>
        <SectionTitle>Topic statement</SectionTitle>
        <p className="text-[13.5px] text-ink/90">{brief.topicStatement || '—'}</p>
      </div>
      {coverage.length > 0 ? (
        <div>
          <SectionTitle>Coverage</SectionTitle>
          <ol className="list-decimal pl-5 text-[13.5px] text-ink/90">
            {coverage.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ol>
        </div>
      ) : null}
      {sections.length > 0 ? (
        <div>
          <SectionTitle>Sections</SectionTitle>
          <ol className="list-decimal pl-5 text-[13.5px] text-ink/90">
            {sections.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ol>
        </div>
      ) : null}
      {filterRules.length > 0 ? (
        <div>
          <SectionTitle>Filter rules</SectionTitle>
          <ul className="list-disc pl-4 text-[13.5px] text-ink/90">
            {filterRules.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {brief.sourceNote ? (
        <div>
          <SectionTitle>Source note</SectionTitle>
          <p className="text-[13.5px] text-ink/90">{brief.sourceNote}</p>
        </div>
      ) : null}
      {brief.keywords.length > 0 ? (
        <div>
          <SectionTitle>Keywords</SectionTitle>
          <InlineList items={brief.keywords} />
        </div>
      ) : null}
    </>
  );
}
