// Whether a check starts by itself: the app's switch, on Settings or in config.yaml, and the project's.

import { getConfig } from '../config.js';
import { getSetting, setSetting } from '../db.js';
import type { ScopeAppSettings } from '../../shared/scopeSettings.js';
import type { Project } from '../../shared/types.js';

/**
 * Whether a digest’s check starts by itself where the user didn’t say: it doesn’t, because for a
 * selection’s own criteria it often can’t tell (#151). A question’s check does.
 */
export const DIGEST_CHECK_STARTS_BY_ITSELF = false;

const KEY = 'config:scopeCheck.automatic';
const DIGEST_KEY = 'config:scopeCheck.automaticDigest';

const stored = (key: string): boolean | null => {
  const value = getSetting(key);
  return value === '1' || value === '0' ? value === '1' : null;
};
const save = (key: string, value: boolean | null): void => setSetting(key, value === null ? null : value ? '1' : '0');
const appDigest = (): boolean => stored(DIGEST_KEY) ?? getConfig().scopeCheck.automaticDigest ?? DIGEST_CHECK_STARTS_BY_ITSELF;

export function appScopeSettings(): ScopeAppSettings {
  const own = stored(KEY);
  const rest = { automaticDigest: appDigest() };
  return own === null ? { automatic: getConfig().scopeCheck.automatic, source: 'yaml', ...rest } : { automatic: own, source: 'app', ...rest };
}

/** What the Settings page saves; null goes back to config.yaml, and what is left out stays. */
export function saveAppScopeSettings({ automatic, automaticDigest }: { automatic?: boolean | null; automaticDigest?: boolean | null }): ScopeAppSettings {
  if (automatic !== undefined) save(KEY, automatic);
  if (automaticDigest !== undefined) save(DIGEST_KEY, automaticDigest);
  return appScopeSettings();
}

/** Who switched it off; null when the check starts by itself. */
export function switchedOff(project: Project): 'app' | 'project' | null {
  if (project.settings.scopeCheck?.automatic === false) return 'project';
  return appScopeSettings().automatic ? null : 'app';
}

/** Whether a digest’s check starts by itself: never where the check doesn’t at all, else the project’s word before the app’s. */
export const digestStartsByItself = (project: Project): boolean => switchedOff(project) === null && (project.settings.scopeCheck?.automaticDigest ?? appDigest());
