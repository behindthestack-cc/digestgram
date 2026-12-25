// The brief check: warnings for the fields a user can edit, never a block.
// Pure and shared: no server-only imports, so the client can run it live.
import { briefFilterRules } from './brief.js';
import { LANGUAGES, detectConfidently, detectLanguage, isLanguageCode, type LanguageCode } from './languages.js';
import type { ProjectBrief } from './types.js';

interface Field {
  /** How the warning names the field. */
  label: string;
  text: string;
}

const RULE_WORDING = 'Filter rule should start with';

/** Whether a warning is about how a filter rule begins. An old brief can have one for each of its rules. */
export const isAboutRuleWording = (warning: string): boolean => warning.startsWith(RULE_WORDING);

const MIN_WORDS = 4;
const MAX_COVERAGE = 5;
const MIN_SECTIONS = 3;
const MAX_SECTIONS = 5;

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) ?? [];

const listFields = (label: string, items: string[] | undefined): Field[] =>
  (items ?? []).filter((t) => t.trim() !== '').map((text, i, all) => ({
    label: all.length > 1 ? `${label} ${i + 1}` : label,
    text,
  }));

/**
 * Warnings for a brief's editable fields: language, coverage size, section count, vague words,
 * writing instructions, time spans and filter rule wording. The description and the interview
 * answers are never read. Keywords are exempt from the language rule only. `languageSetting` is the
 * project's digest language setting; on "auto" the fields only need to agree with each other.
 */
export function checkBrief(brief: ProjectBrief, languageSetting: string): string[] {
  const { language, others } = runChecks(brief, languageSetting);
  return [...language, ...others];
}

/** Only the language rule's warnings: what the digest language selects show beside themselves. */
export function checkBriefLanguage(brief: ProjectBrief, languageSetting: string): string[] {
  return runChecks(brief, languageSetting).language;
}

function runChecks(brief: ProjectBrief, languageSetting: string): { language: string[]; others: string[] } {
  // An unknown setting is treated like "auto".
  const language: LanguageCode | 'auto' = isLanguageCode(languageSetting) ? languageSetting : 'auto';
  const topicStatement = listFields('topic statement', brief.topicStatement ? [brief.topicStatement] : []);
  const coverage = listFields('coverage topic', brief.coverage);
  const sections = listFields('section', brief.sections);
  const rules = listFields('filter rule', briefFilterRules(brief));
  const note = listFields('source note', brief.sourceNote ? [brief.sourceNote] : []);
  const keywords = listFields('keyword', brief.keywords);
  const prose = [...topicStatement, ...coverage, ...sections, ...rules, ...note];
  const languageWarnings: string[] = [];
  const warnings: string[] = [];

  // 1. Language.
  const checked = prose.filter((f) => words(f.text).length >= MIN_WORDS);
  // Only a confident detection counts: unclear text is skipped, never read as English.
  const detected = checked.flatMap((f) => {
    const code = detectConfidently(f.text);
    return code ? [{ f, code }] : [];
  });
  let target: LanguageCode;
  if (language === 'auto') {
    const counts = new Map<LanguageCode, number>();
    for (const { code } of detected) counts.set(code, (counts.get(code) ?? 0) + 1);
    // The majority language wins; a tie goes to the language met first.
    target = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? detectLanguage(prose.map((f) => f.text).join(' '));
  } else {
    target = language;
  }
  const entry = LANGUAGES[target];
  for (const { f, code } of detected) {
    if (code !== target) {
      const expected = language === 'auto' ? `the other fields (${entry.label})` : `the digest language (${entry.label})`;
      languageWarnings.push(`Language: the ${f.label} looks ${LANGUAGES[code].label}, unlike ${expected}.`);
    }
  }

  // 2. Coverage.
  const coverageCount = coverage.length;
  if (coverageCount > MAX_COVERAGE) {
    warnings.push(`Coverage: ${coverageCount} topics; keep it to ${MAX_COVERAGE} at most, ranked.`);
  }

  // 3. Sections (an absent list is an old brief that uses the config's sections).
  if (brief.sections !== undefined && (sections.length < MIN_SECTIONS || sections.length > MAX_SECTIONS)) {
    warnings.push(sections.length === 0 ? `Sections: none yet; add ${MIN_SECTIONS} to ${MAX_SECTIONS}.` : `Sections: ${sections.length} sections; use ${MIN_SECTIONS} to ${MAX_SECTIONS}.`);
  }

  // 4. Vague words.
  const vague = new Set(entry.vagueWords.map((x) => x.toLowerCase()));
  for (const f of [...topicStatement, ...coverage, ...rules]) {
    for (const word of new Set(words(f.text).filter((x) => vague.has(x)))) {
      warnings.push(`Vague word "${word}" in the ${f.label}; say what you mean.`);
    }
  }

  // 5. Writing instructions.
  const instructions = new Set(entry.writingInstructionWords.map((x) => x.toLowerCase()));
  for (const f of [...topicStatement, ...coverage, ...note, ...rules]) {
    for (const word of new Set(words(f.text).filter((x) => instructions.has(x)))) {
      warnings.push(`Writing instruction "${word}" in the ${f.label}; the brief says what to cover, not how to write.`);
    }
  }

  // 6. Time spans, in any editable field.
  for (const f of [...prose, ...keywords]) {
    const hit = entry.timeSpanPatterns.map((p) => f.text.match(p)?.[0]).find(Boolean);
    if (hit) warnings.push(`Time span "${hit}" in the ${f.label}; the lookback is a project setting, not part of the brief.`);
  }

  // 7. Filter rule wording.
  const drop = entry.dropPhrase.toLowerCase();
  for (const f of rules) {
    if (!f.text.trim().toLowerCase().startsWith(drop)) {
      warnings.push(`${RULE_WORDING} "${entry.dropPhrase}": "${f.text.trim()}"`);
    }
  }

  return { language: languageWarnings, others: warnings };
}
