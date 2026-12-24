// What is said once about the model's translations (#131).

const MADE_BY_MODEL = 'Translations and converted dates are made by the model and can be wrong';

/** Of findings: above their table, and in the method note exported with them. */
export const FINDINGS_TRANSLATION_NOTE = `${MADE_BY_MODEL}; a verified quote is what the post says.`;

/** The same where comments were read too. */
export const COMMENT_FINDINGS_TRANSLATION_NOTE = `${MADE_BY_MODEL}; a verified quote is what the post or comment says.`;

/** At an answer that may tell converted days: the same, without the word about quotes. */
export const ANSWER_TRANSLATION_NOTE = `${MADE_BY_MODEL}.`;

/** Of a digest, in its exported method note: it has no converted dates, and the quotes of older ones were never checked. */
export const DIGEST_TRANSLATION_NOTE = 'The translations are the model’s.';
