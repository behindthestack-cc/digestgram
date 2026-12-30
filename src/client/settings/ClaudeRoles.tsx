// The Claude model of each role (#178): an exact version, proven by one tiny request when it is saved.

import { useState } from 'react';
import { api } from '../api';
import { Button, Callout, Field, Input } from '../ui';
import { CHOSEN_ROLES, claudeName, ROLE_NAMES, type ChosenRole } from '../../shared/subscription';
import type { ClaudeModels } from '../../shared/types';

export function ClaudeRoles({ models, onSaved }: { models: ClaudeModels; onSaved: (models: ClaudeModels) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Counted up so that a field whose entry was refused shows the model that stays.
  const [attempt, setAttempt] = useState(0);

  const save = async (role: ChosenRole, model: string | null) => {
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.saveClaudeModel(role, model));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAttempt((n) => n + 1);
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 border-t border-rule pt-3">
      {error ? <Callout tone="bad">{error}</Callout> : null}
      <p className="text-muted">
        Give an exact version of a Claude model, such as claude-haiku-5-5. Saving one sends one tiny request to see that your
        plan can use it.
      </p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {CHOSEN_ROLES.map((role) => {
          const { model, usual } = models.roles[role];
          return (
            <div key={role} className="space-y-1">
              <Field label={ROLE_NAMES[role]} hint={claudeName(model)}>
                <Input
                  key={`${model}:${attempt}`}
                  defaultValue={model}
                  disabled={busy}
                  spellCheck={false}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }}
                  onBlur={(e) => {
                    const typed = e.target.value.trim();
                    if (typed !== model) void save(role, typed || null);
                  }}
                />
              </Field>
              {model === usual ? null : (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save(role, null)}>
                  Back to {usual}
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
