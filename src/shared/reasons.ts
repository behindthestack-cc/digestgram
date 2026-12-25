// Why the prefilter or Jev left a post out, in plain words. The pages, the preview and compare use these.

export const REASON_WORDS: Record<string, string> = {
  // the prefilter
  no_text: 'No text',
  link_only: 'Only a link',
  emoji_or_punctuation_only: 'Only emojis or punctuation',
  too_short: 'Too short',
  language: 'Another language than allowed',
  forward: 'Forwarded from elsewhere',
  low_views: 'Too few views',
  ad_pattern: 'Looks like an advert',
  duplicate: 'Same text as another post',
  near_duplicate: 'Nearly the same text as another post',
  // Jev
  jev_off_topic: 'Off topic',
  jev_low_signal: 'Too little substance',
  jev_promotion: 'Promotion',
  jev_advert: 'Advert',
  jev_error: 'The request to Jev failed',
  jev_refusal: 'Jev refused to judge it',
  // a selection chosen from findings
  from_findings: 'Chosen from findings',
  not_in_findings: 'Not among the chosen findings',
  // a combined selection
  combined: 'In the combination',
  not_combined: 'Not in the combination',
};

/** The verdicts of a selection that was chosen from findings or combined: no model judged anything. */
export const isUnjudgedReason = (reason: string | null | undefined): boolean =>
  reason === 'from_findings' || reason === 'not_in_findings' || reason === 'combined' || reason === 'not_combined';

/** A reason as a reader sees it. One that isn't listed is shown as it was stored. */
export const reasonWords = (reason: string): string => REASON_WORDS[reason] ?? reason;

/** The kind of post Jev named, in words; null where there is none, or where the reason beside it says the same. */
export const kindWords = (kind: string | null, reason: string | null): string | null =>
  !kind || reason === `jev_${kind}` ? null : kind.replaceAll('_', ' ');
