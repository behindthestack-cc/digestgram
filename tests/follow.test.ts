import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { follow, type Followed } from '../src/client/runs/follow.js';

const BEAT = 1000;

interface Question {
  answer: (a: string) => Promise<void>;
  lose: (why: string) => Promise<void>;
}

/** A server that answers when the test says so. An answer that says "done" ends what is followed. */
function server(options: Partial<Followed<string>> = {}) {
  const questions: Question[] = [];
  const shown: string[] = [];
  const failures: string[] = [];
  const following = follow<string>({
    read: () =>
      new Promise<string>((resolve, reject) => {
        const settle = async (how: () => void) => {
          how();
          await vi.advanceTimersByTimeAsync(0);
        };
        questions.push({ answer: (a) => settle(() => resolve(a)), lose: (why) => settle(() => reject(new Error(why))) });
      }),
    show: (a) => (shown.push(a), a !== 'done'),
    fail: (err) => failures.push(err.message),
    every: BEAT,
    ...options,
  });
  return { following, questions, shown, failures };
}

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('following what runs', () => {
  it('drops an answer and a failure of an earlier question once a later one is shown', async () => {
    const { following, questions, shown, failures } = server();
    void following.ask();
    void following.ask();
    void following.ask();
    await questions[2].answer('done');
    await questions[0].answer('running');
    await questions[1].lose('gone');
    expect(shown).toEqual(['done']);
    expect(failures).toEqual([]);
  });

  it('shows every answer of a server that takes longer than the beat', async () => {
    const { questions, shown } = server({ goesOn: true });
    await wait(BEAT * 3);
    expect(questions).toHaveLength(3);
    for (const [i, question] of questions.entries()) await question.answer(`running ${i + 1}`);
    expect(shown).toEqual(['running 1', 'running 2', 'running 3']);
  });

  it('goes on asking after a failure, and still shows an older answer that comes then', async () => {
    const { questions, shown, failures } = server({ goesOn: true });
    await wait(BEAT * 2);
    await questions[1].lose('no connection');
    // Before anything is shown: an answer that says "running" would start a stopped clock again.
    await wait(BEAT);
    expect(questions).toHaveLength(3);
    await questions[0].answer('running');
    expect(failures).toEqual(['no connection']);
    expect(shown).toEqual(['running']);
  });

  it('stops asking at the end, and starts again when an answer to a button says that it goes on', async () => {
    const { following, questions } = server();
    void following.ask();
    await questions[0].answer('running');
    await wait(BEAT);
    await questions[1].answer('done');
    await wait(BEAT * 3);
    expect(questions).toHaveLength(2);
    void following.ask();
    await questions[2].answer('running');
    await wait(BEAT);
    expect(questions).toHaveLength(4);
  });

  it('asks, shows and says nothing any more once it is stopped', async () => {
    const { following, questions, shown, failures } = server({ goesOn: true });
    await wait(BEAT * 2);
    following.stop();
    await questions[0].answer('running');
    await questions[1].lose('gone');
    await wait(BEAT * 3);
    expect(questions).toHaveLength(2);
    expect(shown).toEqual([]);
    expect(failures).toEqual([]);
  });

  it('keeps the beat steady, or starts it anew with every answer shown', async () => {
    const steady = server({ goesOn: true });
    const anew = server({ goesOn: true, sinceAnswer: true });
    await wait(BEAT * 1.6);
    await steady.questions[0].answer('running');
    await anew.questions[0].answer('running');
    await wait(BEAT * 0.6);
    expect(steady.questions).toHaveLength(2);
    expect(anew.questions).toHaveLength(1);
    await wait(BEAT * 0.4);
    expect(anew.questions).toHaveLength(2);
  });

  it('takes an answer that came another way, which makes what is on its way late', async () => {
    const { following, questions, shown } = server({ goesOn: true });
    await wait(BEAT);
    following.put('done');
    await questions[0].answer('running');
    await wait(BEAT * 3);
    expect(shown).toEqual(['done']);
    expect(questions).toHaveLength(1);
  });

  it('tells the failure of a question asked with words of its own there and not to fail', async () => {
    const { following, questions, failures } = server();
    const own: string[] = [];
    void following.ask((err) => own.push(err.message));
    await questions[0].lose('refused');
    expect(own).toEqual(['refused']);
    expect(failures).toEqual([]);
  });
});
