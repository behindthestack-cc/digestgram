/** Jev's reasons that are no verdict: the request failed, or Jev refused the post. Such a post is without an answer, and never "dropped". */
export const WITHOUT_ANSWER_REASONS: readonly string[] = ['jev_error', 'jev_refusal'];

export const isWithoutAnswer = (reason: string | null | undefined): boolean => WITHOUT_ANSWER_REASONS.includes(reason ?? '');
