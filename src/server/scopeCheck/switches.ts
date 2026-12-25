// Whether a check starts by itself: the app's switch, on Settings or in config.yaml, and the project's.

import { getConfig } from '../config.js';
import { getSetting, setSetting } from '../db.js';
import type { ScopeAppSettings } from '../../shared/scopeSettings.js';
import type { Project } from '../../shared/types.js';

const KEY = 'config:scopeCheck.automatic';

export function appScopeSettings(): ScopeAppSettings {
  const stored = getSetting(KEY);
  if (stored === '1' || stored === '0') return { automatic: stored === '1', source: 'app' };
  return { automatic: getConfig().scopeCheck.automatic, source: 'yaml' };
}

/** What the Settings page saves; null goes back to config.yaml. */
export function saveAppScopeSettings(automatic: boolean | null): ScopeAppSettings {
  setSetting(KEY, automatic === null ? null : automatic ? '1' : '0');
  return appScopeSettings();
}

/** Who switched it off; null when the check starts by itself. */
export function switchedOff(project: Project): 'app' | 'project' | null {
  if (project.settings.scopeCheck?.automatic === false) return 'project';
  return appScopeSettings().automatic ? null : 'app';
}
