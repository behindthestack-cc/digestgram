import { getConfig } from './config.js';
import { getSetting, setSetting } from './db.js';

export type SecretKey = 'telegram.apiId' | 'telegram.apiHash' | 'telegram.phone' | 'llm.apiKey';
export type SecretSource = 'env' | 'app' | null;

const ENV_NAMES: Record<SecretKey, string> = {
  'telegram.apiId': 'TELEGRAM_API_ID',
  'telegram.apiHash': 'TELEGRAM_API_HASH',
  'telegram.phone': 'TELEGRAM_PHONE',
  'llm.apiKey': 'OPENROUTER_API_KEY',
};

/**
 * Secrets come from the environment first (config.yaml references them), and can be
 * overridden by values entered in the setup wizard, which are stored in the local SQLite DB.
 */
export function getSecret(key: SecretKey): { value: string | null; source: SecretSource } {
  const stored = getSetting(`secret:${key}`);
  if (stored && stored.trim() !== '') return { value: stored.trim(), source: 'app' };
  const env = process.env[ENV_NAMES[key]];
  if (env && env.trim() !== '') return { value: env.trim(), source: 'env' };
  return { value: null, source: null };
}

export function setSecret(key: SecretKey, value: string | null): void {
  setSetting(`secret:${key}`, value === null || value.trim() === '' ? null : value.trim());
}

export function telegramCredentials(): { apiId: number; apiHash: string } | null {
  const id = getSecret('telegram.apiId').value;
  const hash = getSecret('telegram.apiHash').value;
  if (!id || !hash) return null;
  const apiId = Number(id);
  if (!Number.isInteger(apiId) || apiId <= 0) return null;
  return { apiId, apiHash: hash };
}

export function openRouterKey(): string | null {
  const cfg = getConfig();
  const { value } = getSecret('llm.apiKey');
  if (value) return value;
  return cfg.llm.apiKey && cfg.llm.apiKey.trim() !== '' ? cfg.llm.apiKey.trim() : null;
}

export function maskSecret(value: string | null): string | null {
  if (!value) return null;
  if (value.length <= 8) return '••••';
  return `${value.slice(0, 4)}••••${value.slice(-4)}`;
}
