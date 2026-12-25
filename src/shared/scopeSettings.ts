// A project's own values for the scope check (#148), and the app's switch for the check that starts
// by itself. What a project leaves out is as the app has it.

export interface ProjectScopeSettings {
  /** False: no check of this project starts by itself. */
  automatic?: boolean;
  /** Whether a digest’s check of this project starts by itself; left out, as the app has it. */
  automaticDigest?: boolean;
  /** The borders between the results, as shares of the matching posts and a number of posts. */
  fitsShare?: number;
  mayMissShare?: number;
  tooLittle?: number;
  /** The sizes of the two samples. */
  selected?: number;
  leftOut?: number;
  /** The stronger model that reads the unclear posts. */
  readerModel?: string;
  /** The most one check costs, in USD. */
  limitUsd?: number;
  /** Search words that always count for this project, beside those of the check. */
  words?: string[];
}

export interface ScopeAppSettings {
  automatic: boolean;
  source: 'app' | 'yaml';
  automaticDigest: boolean;
}

/** How long the form of a question waits after the last change before the check starts by itself. */
export const AUTO_CHECK_PAUSE_MS = 3000;
