// The switch “Chat models”: where every role but Jev asks. The next settings of the subscription go here.

import { useEffect, useState } from 'react';
import { api } from '../api';
import { UsageStopSettings } from './UsageStop';
import { Button, Callout, Card, CardHeader, Spinner } from '../ui';
import type { ChatModels, ClaudeModels } from '../../shared/types';
import { useApp } from '../appState';
import { ClaudeRoles } from './ClaudeRoles';
import { CHOSEN_ROLES, CLAUDE_MODELS, onSubscription } from '../../shared/subscription';

const named = (id: string): string => onSubscription(id)!.name;

const CHOICES: { source: ChatModels['source']; label: string }[] = [
  { source: 'openrouter', label: 'OpenRouter' },
  { source: 'claude', label: 'Claude subscription' },
];

export function ChatModelsCard() {
  const { refresh } = useApp();
  const [models, setModels] = useState<ClaudeModels | null>(null);
  const [current, setCurrent] = useState<ChatModels | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState<ChatModels['source'] | null>(null);

  useEffect(() => {
    api.chatModels().then(setCurrent, (err: Error) => setError(err.message));
    api.claudeModels().then(setModels, (err: Error) => setError(err.message));
  }, []);

  const choose = async (source: ChatModels['source']) => {
    setAsked(source);
    setError(null);
    try {
      setCurrent(await api.saveChatModels(source));
      // The footer and the forms name the models that are asked.
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAsked(null);
    }
  };

  const chosen = models !== null && CHOSEN_ROLES.some((role) => models.roles[role].model !== models.roles[role].usual);
  const choosable = models !== null && (current?.source === 'claude' || chosen);
  const saved = (next: ClaudeModels) => {
    setModels(next);
    void refresh();
  };

  return (
    <Card>
      <CardHeader title="Chat models" subtitle="Who is asked by every role but Jev, which always asks OpenRouter." />
      <div className="space-y-3 p-5 text-[13px] text-ink/90">
        {error ? <Callout tone="bad">{error}</Callout> : null}
        {current ? (
          <div className="flex flex-wrap gap-2">
            {CHOICES.map(({ source, label }) => (
              <Button
                key={source}
                size="sm"
                variant={current.source === source ? 'primary' : 'secondary'}
                aria-pressed={current.source === source}
                loading={asked === source}
                disabled={asked !== null}
                onClick={() => void (current.source === source ? undefined : choose(source))}
              >
                {label}
              </Button>
            ))}
          </div>
        ) : error ? null : (
          <Spinner />
        )}
        <p>
          {choosable ? (
            'On the Claude subscription, each role asks the model below.'
          ) : (
            <>
              On the Claude subscription, the planner, the reconciler, the writer and the second model of a scope check ask{' '}
              {named(CLAUDE_MODELS.writer)}, and the readers and the proofreader {named(CLAUDE_MODELS.reader)}.
            </>
          )}{' '}
          Your texts then go to Anthropic, except those for Jev. It works with the Claude Code that you installed; choosing it sends
          one tiny request to see that it answers.
        </p>
        {choosable ? <ClaudeRoles models={models} onSaved={saved} /> : null}
        <p className="text-muted">A job that is running keeps the models it began with.</p>
        {/* Anew after a switch, whose connection test can have said the share. */}
        {current ? <UsageStopSettings key={current.source} onClaude={current.source === 'claude'} /> : null}
      </div>
    </Card>
  );
}
