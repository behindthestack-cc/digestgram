import type { ProjectBrief } from './types.js';

/** A brief's filter rules: the filter rules when present, otherwise the legacy exclusions. Never rewrites the brief. */
export function briefFilterRules(brief: Pick<ProjectBrief, 'filterRules' | 'exclusions'>): string[] {
  return brief.filterRules ?? brief.exclusions ?? [];
}

/** The brief as the Project page saves it: filter rules (legacy exclusions moved in) and no legacy key. */
export function briefInNewShape(brief: ProjectBrief): ProjectBrief {
  const { exclusions: _legacy, ...rest } = brief;
  return { ...rest, filterRules: briefFilterRules(brief) };
}

const cleaned = (items: string[]) => items.map((s) => s.trim()).filter(Boolean);

/** What the editor saves: the new shape, with blank list items (coverage, sections, filter rules, keywords) dropped. */
export function briefToSave(brief: ProjectBrief): ProjectBrief {
  const b = briefInNewShape(brief);
  return {
    ...b,
    keywords: cleaned(b.keywords),
    filterRules: cleaned(b.filterRules ?? []),
    ...(b.coverage ? { coverage: cleaned(b.coverage) } : {}),
    ...(b.sections ? { sections: cleaned(b.sections) } : {}),
  };
}
