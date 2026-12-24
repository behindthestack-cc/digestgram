import type { RunPhase } from './types.js';

/** The phases from the writer on, in which a digest can't be cancelled any more. */
export const WRITING_PHASES: readonly RunPhase[] = ['write', 'proofread', 'render'];
