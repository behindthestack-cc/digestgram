// The app's switch for the check that starts by itself (#148).

import React, { useEffect, useState } from 'react';
import { request } from '../api';
import { Callout, Card, CardHeader, formatUsd } from '../ui';
import { CHECK_LIMIT_USD } from '../../shared/scopeCheck';
import type { ScopeAppSettings } from '../../shared/scopeSettings';

export function AppScopeCard() {
  const [settings, setSettings] = useState<ScopeAppSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    request<ScopeAppSettings>('/api/scope-check/settings').then(setSettings, (err: Error) => setError(err.message));
  }, []);
  const save = (changed: { automatic?: boolean; automaticDigest?: boolean }) =>
    request<ScopeAppSettings>('/api/scope-check/settings', { method: 'POST', body: JSON.stringify(changed) }).then(
      setSettings,
      (err: Error) => setError(err.message),
    );
  return (
    <Card>
      <CardHeader title="Scope check" subtitle="Whether a selection holds the posts a question is about." />
      <div className="space-y-2 p-5">
        {error ? <Callout tone="bad">{error}</Callout> : null}
        {settings ? (
          <>
            <label className="flex items-start gap-2 text-[13px] text-ink">
              <input type="checkbox" className="mt-0.5" checked={settings.automatic} onChange={(e) => void save({ automatic: e.target.checked })} />
              <span>
                Start a check by itself for every question. It costs a cent or so, at most {formatUsd(CHECK_LIMIT_USD)} unless a project sets another limit, and never
                holds anything up. A project can switch it off for itself.
              </span>
            </label>
            <label className="flex items-start gap-2 text-[13px] text-ink">
              <input
                type="checkbox"
                className="mt-0.5"
                disabled={!settings.automatic}
                checked={settings.automatic && settings.automaticDigest}
                onChange={(e) => void save({ automaticDigest: e.target.checked })}
              />
              <span>Start one for every digest too. Off, a digest has a button for it: its check can often only give a wide range.</span>
            </label>
          </>
        ) : null}
      </div>
    </Card>
  );
}
