import { useEffect, useState } from 'react';
import { PlugZap } from 'lucide-react';
import type { ClaudeCodeStatus } from '../shared/types';
import { CLAUDE_PROBLEMS, resetWords } from '../shared/claudeWords';
import { api } from './api';
import { Button, Callout, Card, CardHeader, Pill, Spinner } from './ui';

interface Said {
  pill: string;
  tone: 'neutral' | 'ok' | 'warn' | 'bad';
  text: string;
  /** What to run in a terminal. */
  commands?: string[];
  after?: string;
}

const LOG_IN = 'claude auth login';

const NOT_ANSWERING: Record<Extract<ClaudeCodeStatus, { why: string }>['why'], Said> = {
  outdated: { pill: 'Update Claude Code', tone: 'bad', text: CLAUDE_PROBLEMS.outdated, commands: ['claude update'] },
  refused: {
    pill: 'Not answering',
    tone: 'bad',
    text: CLAUDE_PROBLEMS.refused,
    commands: [LOG_IN],
    after: 'If CLAUDE_CODE_OAUTH_TOKEN is set for Digestgram, make a new token with “claude setup-token”, set it there and restart Digestgram.',
  },
  'paid-login': {
    pill: 'Not answering',
    tone: 'bad',
    text: CLAUDE_PROBLEMS['paid-login'],
    commands: [LOG_IN],
  },
  'usage-limit': { pill: 'Limit reached', tone: 'warn', text: CLAUDE_PROBLEMS['usage-limit'] },
  'no-reply': {
    pill: 'Not answering',
    tone: 'bad',
    text: `${CLAUDE_PROBLEMS['no-reply']} Run this to see why:`,
    commands: ['claude -p "ok?"'],
  },
};

const STATES: Record<Exclude<ClaudeCodeStatus['state'], 'not-answering'>, Said> = {
  'not-installed': {
    pill: 'Not installed',
    tone: 'neutral',
    text: `${CLAUDE_PROBLEMS['not-installed']} Install it (the first line on macOS and Linux, the second in Windows PowerShell), then log in:`,
    commands: ['curl -fsSL https://claude.ai/install.sh | bash', 'irm https://claude.ai/install.ps1 | iex', LOG_IN],
    after: 'Restart Digestgram if it still does not find it.',
  },
  'not-logged-in': {
    pill: 'Not logged in',
    tone: 'warn',
    text: CLAUDE_PROBLEMS['not-logged-in'],
    commands: [LOG_IN],
    after: 'If Digestgram runs in Docker, run “claude setup-token” on your computer and start the container with CLAUDE_CODE_OAUTH_TOKEN.',
  },
  untested: { pill: 'Not tested', tone: 'neutral', text: 'Claude Code is installed and logged in. Test the connection to see that it answers.' },
  working: { pill: 'Working', tone: 'ok', text: 'Claude Code answers.' },
};

const capitalised = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** Whether the Claude subscription can be used. Opening it asks no model; the button does. */
export function ClaudeCodeCard() {
  const [found, setFound] = useState<ClaudeCodeStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const show = async (request: () => Promise<ClaudeCodeStatus>) => {
    setBusy(true);
    setError(null);
    try {
      setFound(await request());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => void show(api.claudeCode), []);

  const said = found && (found.state === 'not-answering' ? NOT_ANSWERING[found.why] : STATES[found.state]);

  return (
    <Card>
      <CardHeader
        title="Claude subscription (optional)"
        subtitle="Your own Claude plan, used through the Claude Code you installed and logged in to. Digestgram works without it."
        action={said ? <Pill tone={said.tone}>{said.pill}</Pill> : null}
      />
      <div className="space-y-3 p-5 text-[13.5px] text-ink/90">
        {error ? <Callout tone="bad">{error}</Callout> : null}
        {found && said ? (
          <>
            <p>
              {said.text}
              {resetWords(found)}
            </p>
            {said.commands?.map((command) => (
              <pre key={command} className="whitespace-pre-wrap [overflow-wrap:anywhere] rounded-md bg-[#f3f0e9] px-3 py-2 font-mono text-[12.5px]">
                {command}
              </pre>
            ))}
            {said.after ? <p>{said.after}</p> : null}
            {found.plan ? <p className="text-muted">Plan: {capitalised(found.plan)}</p> : null}
          </>
        ) : error ? null : (
          <Spinner />
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" onClick={() => void show(api.testClaudeCode)} loading={busy} icon={<PlugZap className="h-3.5 w-3.5" />}>
            Test connection
          </Button>
          <span className="text-[12.5px] text-muted">Sends one tiny request on your plan.</span>
        </div>
      </div>
    </Card>
  );
}
