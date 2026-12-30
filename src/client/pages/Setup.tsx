import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ExternalLink, KeyRound, LogOut, Phone, ShieldCheck, Sparkles, ArrowRight, RefreshCw } from 'lucide-react';
import { api } from '../api';
import { ClaudeCodeCard } from '../ClaudeCodeCard';
import { useApp } from '../appState';
import { useClaudeName } from '../claudeModels';
import { navigate } from '../navigation/route';
import { Button, Callout, Card, CardHeader, Field, Input, Pill, Spinner, Stepper, formatUsd } from '../ui';

const STEPS = ['Telegram app', 'Telegram login', 'OpenRouter key', 'Pipeline'];

interface Verification {
  key: { label: string; usageUsd: number | null; limitUsd: number | null } | null;
  chat: { model: string; ok: boolean; latencyMs: number; error?: string };
  decisions: { model: string; ok: boolean; latencyMs: number; answer?: unknown; error?: string };
}

export function SetupPage() {
  const { status, refresh, setStatus } = useApp();
  const claudeAsked = useClaudeName();
  const [step, setStep] = useState<number | null>(null);

  // step 1 — credentials
  const [apiId, setApiId] = useState('');
  const [apiHash, setApiHash] = useState('');
  const [credError, setCredError] = useState<string | null>(null);
  const [credBusy, setCredBusy] = useState(false);

  // step 2 — login
  const [phone, setPhone] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [codeViaApp, setCodeViaApp] = useState(true);
  const [code, setCode] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // step 3 — openrouter
  const [orKey, setOrKey] = useState('');
  const [orError, setOrError] = useState<string | null>(null);
  const [orBusy, setOrBusy] = useState(false);
  const [verification, setVerification] = useState<Verification | null>(null);

  // step 4 — test
  const [testing, setTesting] = useState(false);

  const initialStep = useMemo(() => {
    if (!status) return 0;
    if (!status.telegram.hasCredentials) return 0;
    if (!status.telegram.authorized) return 1;
    if (!status.openrouter.hasKey) return 2;
    return 3;
  }, [status]);

  useEffect(() => {
    if (step === null && status) setStep(initialStep);
  }, [status, step, initialStep]);

  useEffect(() => {
    if (status?.telegram.phone && !phone) setPhone(status.telegram.phone);
  }, [status, phone]);

  if (!status) return <Spinner />;

  const saveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setCredError(null);
    setCredBusy(true);
    try {
      const next = await api.saveTelegramCredentials(apiId.trim(), apiHash.trim());
      setStatus(next);
      setStep(1);
    } catch (err) {
      setCredError((err as Error).message);
    } finally {
      setCredBusy(false);
    }
  };

  const sendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await api.sendCode(phone.trim());
      setCodeViaApp(res.isCodeViaApp);
      setCodeSent(true);
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthBusy(false);
    }
  };

  const verifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await api.verifyCode(code.trim());
      setStatus(res.status);
      if (res.needsPassword) {
        setNeedsPassword(true);
        setHint(res.hint);
      } else {
        setCodeSent(false);
        setCode('');
        setStep(2);
      }
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthBusy(false);
    }
  };

  const verifyPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await api.verifyPassword(password);
      setStatus(res.status);
      setNeedsPassword(false);
      setPassword('');
      setStep(2);
    } catch (err) {
      const message = (err as Error).message;
      // Telegram invalidated the half-finished login: go back to the phone step.
      if (/no longer valid|expired/i.test(message)) {
        resetAuthFlow();
      }
      setAuthError(message);
    } finally {
      setAuthBusy(false);
    }
  };

  const resetAuthFlow = () => {
    setCodeSent(false);
    setNeedsPassword(false);
    setCode('');
    setPassword('');
    setHint(null);
  };

  const saveOpenRouter = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrError(null);
    setOrBusy(true);
    try {
      const res = await api.saveOpenRouterKey(orKey.trim());
      setStatus(res.status);
      if (res.verification) setVerification(res.verification);
      if (!res.ok) setOrError(res.error ?? 'The key was saved but could not be verified.');
      setOrKey('');
    } catch (err) {
      setOrError((err as Error).message);
    } finally {
      setOrBusy(false);
    }
  };

  const runTests = async () => {
    setTesting(true);
    try {
      setVerification(await api.verifyModels());
    } catch (err) {
      setOrError((err as Error).message);
    } finally {
      setTesting(false);
    }
  };

  const current = step ?? initialStep;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[22px] font-semibold tracking-tight text-ink">Setup</h1>
        <p className="mt-1 text-[13.5px] text-muted">
          Two keys are needed: a Telegram application (to walk channels as your account) and an OpenRouter key (for the
          models). Everything is stored locally in this project’s <code className="font-mono text-[12.5px]">data/</code>{' '}
          folder.
        </p>
      </header>

      <Stepper steps={STEPS} current={current} />

      {/* ---------------------------------------------------------- step 1 */}
      {current === 0 ? (
        <Card>
          <CardHeader
            title="1 · Create a Telegram application"
            subtitle="Telegram’s “similar channels” list is only available to user accounts, so this app logs in as you — not as a bot."
          />
          <div className="space-y-5 p-5">
            <ol className="space-y-2.5 text-[13.5px] text-ink/90">
              <li className="flex gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#f3f0e9] text-[11.5px] font-semibold">
                  1
                </span>
                <span>
                  Open{' '}
                  <a className="text-accent underline" href="https://my.telegram.org" target="_blank" rel="noreferrer">
                    my.telegram.org <ExternalLink className="inline h-3 w-3" />
                  </a>{' '}
                  and log in with the phone number of the account you want to read channels with.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#f3f0e9] text-[11.5px] font-semibold">
                  2
                </span>
                <span>
                  Go to <strong>API development tools</strong> and fill the form: App title <em>Digestgram</em>, Short
                  name <em>digestgram</em>, Platform <em>Desktop</em>. The URL field can stay empty.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#f3f0e9] text-[11.5px] font-semibold">
                  3
                </span>
                <span>
                  Copy <strong>App api_id</strong> (a number) and <strong>App api_hash</strong> (32 hex characters) into
                  the fields below.
                </span>
              </li>
            </ol>

            <Callout tone="neutral" title="Good to know">
              <ul className="list-disc space-y-1 pl-4">
                <li>These are not a bot token — a bot cannot read similar-channel data at all.</li>
                <li>
                  Non-Premium accounts get a shorter similar-channels list per channel, so the bubble may come out
                  smaller.
                </li>
                <li>
                  Telegram’s API terms ask that data not be used to train AI models. This app only reads public channels
                  to write digests for you.
                </li>
              </ul>
            </Callout>

            <form onSubmit={saveCredentials} className="grid gap-4 sm:grid-cols-2">
              <Field label="App api_id" required hint="Digits only, e.g. 1234567">
                <Input
                  value={apiId}
                  onChange={(e) => setApiId(e.target.value)}
                  placeholder="1234567"
                  inputMode="numeric"
                  autoComplete="off"
                />
              </Field>
              <Field label="App api_hash" required hint="32 hexadecimal characters">
                <Input
                  value={apiHash}
                  onChange={(e) => setApiHash(e.target.value)}
                  placeholder="0123456789abcdef0123456789abcdef"
                  autoComplete="off"
                  className="font-mono"
                />
              </Field>
              <div className="sm:col-span-2">
                {credError ? (
                  <div className="mb-3">
                    <Callout tone="bad">{credError}</Callout>
                  </div>
                ) : null}
                <Button type="submit" variant="primary" loading={credBusy} icon={<KeyRound className="h-4 w-4" />}>
                  Save and continue
                </Button>
              </div>
            </form>
          </div>
        </Card>
      ) : null}

      {/* ---------------------------------------------------------- step 2 */}
      {current === 1 ? (
        <Card>
          <CardHeader
            title="2 · Log in to Telegram"
            subtitle="Telegram sends a login code to your app (or by SMS). The session is stored locally and reused."
            action={
              <Button size="sm" variant="ghost" onClick={() => setStep(0)}>
                Edit credentials
              </Button>
            }
          />
          <div className="space-y-5 p-5">
            {status.telegram.authorized ? (
              <div className="space-y-4">
                <Callout tone="ok" title="Connected">
                  {status.telegram.user ? (
                    <>
                      Logged in as{' '}
                      <strong>
                        {status.telegram.user.firstName ?? 'account'}
                        {status.telegram.user.username ? ` (@${status.telegram.user.username})` : ''}
                      </strong>
                      {status.telegram.user.premium ? ' · Premium' : ' · standard account'}.
                    </>
                  ) : (
                    'Logged in.'
                  )}
                </Callout>
                <div className="flex gap-2">
                  <Button variant="primary" onClick={() => setStep(2)} icon={<ArrowRight className="h-4 w-4" />}>
                    Continue to OpenRouter
                  </Button>
                  <Button
                    variant="ghost"
                    icon={<LogOut className="h-4 w-4" />}
                    onClick={async () => {
                      setStatus(await api.logout());
                      setCodeSent(false);
                    }}
                  >
                    Log out
                  </Button>
                </div>
              </div>
            ) : !codeSent && !needsPassword ? (
              <form onSubmit={sendCode} className="max-w-md space-y-4">
                <Field
                  label="Phone number"
                  required
                  hint="International format with country code, e.g. +4915112345678. This is the account the crawler reads channels with."
                >
                  <Input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+49 151 12345678"
                    autoComplete="tel"
                  />
                </Field>
                {authError ? <Callout tone="bad">{authError}</Callout> : null}
                <Button type="submit" variant="primary" loading={authBusy} icon={<Phone className="h-4 w-4" />}>
                  Send login code
                </Button>
              </form>
            ) : needsPassword ? (
              <form onSubmit={verifyPassword} className="max-w-md space-y-4">
                <Callout tone="neutral" title="Two-step verification">
                  This account is protected by a cloud password. Enter it to finish the login.
                  {hint ? (
                    <>
                      {' '}
                      Hint: <strong>{hint}</strong>
                    </>
                  ) : null}
                </Callout>
                <Field label="Cloud password" required>
                  <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
                </Field>
                {authError ? <Callout tone="bad">{authError}</Callout> : null}
                <div className="flex gap-2">
                  <Button type="submit" variant="primary" loading={authBusy} icon={<ShieldCheck className="h-4 w-4" />}>
                    Unlock
                  </Button>
                  <Button type="button" variant="ghost" onClick={resetAuthFlow}>
                    Start over
                  </Button>
                </div>
              </form>
            ) : (
              <form onSubmit={verifyCode} className="max-w-md space-y-4">
                <Callout tone="neutral">
                  Telegram sent a code {codeViaApp ? 'to your Telegram app (message from “Telegram”)' : 'by SMS'}. It is
                  valid for a few minutes.
                </Callout>
                <Field label="Login code" required>
                  <Input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="12345"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    className="font-mono tracking-widest"
                  />
                </Field>
                {authError ? <Callout tone="bad">{authError}</Callout> : null}
                <div className="flex gap-2">
                  <Button type="submit" variant="primary" loading={authBusy}>
                    Verify code
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      resetAuthFlow();
                      setAuthError(null);
                    }}
                  >
                    Start over
                  </Button>
                </div>
              </form>
            )}
          </div>
        </Card>
      ) : null}

      {/* ---------------------------------------------------------- step 3 */}
      {current === 2 ? (
        <Card>
          <CardHeader
            title="3 · Connect OpenRouter"
            subtitle="One key covers everything: the planner, the readers, the writer and the Jev classifier."
          />
          <div className="space-y-5 p-5">
            <ol className="space-y-2.5 text-[13.5px] text-ink/90">
              <li className="flex gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#f3f0e9] text-[11.5px] font-semibold">
                  1
                </span>
                <span>
                  Create a key at{' '}
                  <a
                    className="text-accent underline"
                    href="https://openrouter.ai/settings/keys"
                    target="_blank"
                    rel="noreferrer"
                  >
                    openrouter.ai/settings/keys <ExternalLink className="inline h-3 w-3" />
                  </a>
                  . It starts with <code className="font-mono text-[12.5px]">sk-or-</code>.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#f3f0e9] text-[11.5px] font-semibold">
                  2
                </span>
                <span>
                  Add a few dollars of credit — a digest run typically costs well under a cent per channel, and Jev is
                  billed per input token only.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#f3f0e9] text-[11.5px] font-semibold">
                  3
                </span>
                <span>Paste the key below. It is verified immediately against both the chat and the decisions API.</span>
              </li>
            </ol>

            <form onSubmit={saveOpenRouter} className="max-w-xl space-y-4">
              <Field label="OpenRouter API key" required>
                <Input
                  type="password"
                  value={orKey}
                  onChange={(e) => setOrKey(e.target.value)}
                  placeholder="sk-or-v1-…"
                  autoComplete="off"
                  className="font-mono"
                />
              </Field>
              {orError ? <Callout tone="bad">{orError}</Callout> : null}
              <Button type="submit" variant="primary" loading={orBusy} icon={<KeyRound className="h-4 w-4" />}>
                Save and verify
              </Button>
            </form>

            {verification ? <VerificationPanel verification={verification} /> : null}

            {status.openrouter.hasKey ? (
              <div className="flex gap-2">
                <Button variant="primary" onClick={() => setStep(3)} icon={<ArrowRight className="h-4 w-4" />}>
                  Continue
                </Button>
                <Button variant="ghost" onClick={() => void refresh()}>
                  Refresh status
                </Button>
              </div>
            ) : null}
          </div>
        </Card>
      ) : null}

      {/* ---------------------------------------------------------- step 4 */}
      {current === 3 ? (
        <div className="space-y-5">
          <Card>
            <CardHeader
              title="4 · The pipeline"
              subtitle="A run passes the first two stages; writing a digest adds the other two. Cheap stages come first, so the expensive model only sees what survived."
              action={
                <Button size="sm" onClick={runTests} loading={testing} icon={<RefreshCw className="h-3.5 w-3.5" />}>
                  {claudeAsked('writer') ? 'Test OpenRouter' : 'Test models'}
                </Button>
              }
            />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <Stage
                n={1}
                title="Deterministic prefilter"
                model="no model · free"
                body="Drops empty, link-only and emoji-only posts, ads matching regexes, posts outside the language allow-list, low-view posts and near-duplicates across the whole bubble."
              />
              <Stage
                n={2}
                title="Jev classifier"
                model={status.openrouter.models.jev}
                body="A typed decision model: per post it returns P(relevant), a 0–3 signal score and a kind (news, analysis, promotion…). Dozens of posts per request. It also gates which channels are worth walking further."
              />
              <Stage
                n={3}
                title="Readers"
                model={claudeAsked('reader') ?? (status.config.llm.readerModel || status.config.llm.filterModel)}
                body="Small models go through every surviving post in parts and write for each a one-line gist, a topic and how important it is."
              />
              <Stage
                n={4}
                title="Writer model"
                model={claudeAsked('writer') ?? status.openrouter.models.writer}
                body="Gets the most important posts in full and further ones as gists, and turns them into a structured document, which is validated and rendered to a printable HTML page."
              />
            </div>
          </Card>

          {verification ? <VerificationPanel verification={verification} /> : null}

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={() => navigate('new')} icon={<Sparkles className="h-4 w-4" />}>
              Create your first project
            </Button>
            {status.ready ? (
              <Pill tone="ok">
                <CheckCircle2 className="h-3 w-3" /> ready
              </Pill>
            ) : (
              <Pill tone="warn">not ready</Pill>
            )}
            <a className="text-[13px] text-accent underline" href="#/settings">
              Global settings →
            </a>
          </div>
        </div>
      ) : null}

      <ClaudeCodeCard />

      {/* step navigation for already-completed steps */}
      <div className="flex flex-wrap gap-2 pt-1">
        {STEPS.map((label, i) => (
          <Button key={label} size="sm" variant={i === current ? 'secondary' : 'ghost'} onClick={() => setStep(i)}>
            {label}
          </Button>
        ))}
      </div>
    </div>
  );
}

function Stage({ n, title, model, body }: { n: number; title: string; model: string; body: string }) {  return (
    <div className="rounded-md border border-rule p-4">
      <div className="mb-2 flex items-center gap-2">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent-soft text-[11.5px] font-semibold text-accent">
          {n}
        </span>
        <h3 className="text-[14px] font-semibold text-ink">{title}</h3>
      </div>
      <p className="mb-2 font-mono text-[11.5px] text-muted">{model}</p>
      <p className="text-[13px] leading-relaxed text-ink/85">{body}</p>
    </div>
  );
}

function VerificationPanel({ verification }: { verification: Verification }) {
  const decision = verification.decisions.answer as { noul?: number } | undefined;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-md border border-rule p-4">
        <div className="mb-1 flex items-center justify-between">
          <span className="text-[13px] font-semibold">Chat completions</span>
          <Pill tone={verification.chat.ok ? 'ok' : 'bad'}>{verification.chat.ok ? 'ok' : 'failed'}</Pill>
        </div>
        <p className="font-mono text-[12px] text-muted">{verification.chat.model}</p>
        <p className="mt-2 text-[13px] text-ink/85">
          {verification.chat.ok ? `Answered in ${verification.chat.latencyMs} ms` : verification.chat.error}
        </p>
      </div>
      <div className="rounded-md border border-rule p-4">
        <div className="mb-1 flex items-center justify-between">
          <span className="text-[13px] font-semibold">Jev decisions</span>
          <Pill tone={verification.decisions.ok ? 'ok' : 'bad'}>{verification.decisions.ok ? 'ok' : 'failed'}</Pill>
        </div>
        <p className="font-mono text-[12px] text-muted">{verification.decisions.model}</p>
        <p className="mt-2 text-[13px] text-ink/85">
          {verification.decisions.ok ? (
            <>
              Answered in {verification.decisions.latencyMs} ms
              {typeof decision?.noul === 'number' ? ` · P(tech news) = ${decision.noul.toFixed(2)}` : ''}
            </>
          ) : (
            verification.decisions.error
          )}
        </p>
      </div>
      {verification.key ? (
        <p className="text-[12.5px] text-muted sm:col-span-2">
          Key “{verification.key.label}”
          {verification.key.usageUsd !== null ? ` · used ${formatUsd(verification.key.usageUsd)}` : ''}
          {verification.key.limitUsd !== null ? ` · limit ${formatUsd(verification.key.limitUsd)}` : ''}
        </p>
      ) : null}
    </div>
  );
}
