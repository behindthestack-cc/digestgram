import type { ProjectBrief } from './types.js';

/** A brief's filter rules: the filter rules when present, otherwise the legacy exclusions. Never rewrites the brief. */
export function briefFilterRules(brief: Pick<ProjectBrief, 'filterRules' | 'exclusions'>): string[] {
  return brief.filterRules ?? brief.exclusions ?? [];
}

/** The brief in the new shape: filter rules (legacy exclusions moved in) and no legacy key. `briefToSave` builds on it. */
export function briefInNewShape(brief: ProjectBrief): ProjectBrief {
  const { exclusions: _legacy, ...rest } = brief;
  return { ...rest, filterRules: briefFilterRules(brief) };
}

/** The items trimmed, blanks dropped. */
export const cleaned = (items: string[] | undefined): string[] => (items ?? []).map((s) => s.trim()).filter(Boolean);

/** What the Project page and the wizard save: the new shape, with blank list items (coverage, sections, filter rules, keywords) dropped. */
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
