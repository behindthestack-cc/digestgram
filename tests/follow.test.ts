import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/client/api.js';
import { follow, type Followed } from '../src/client/runs/follow.js';

const BEAT = 1000;

interface Question {
  answer: (a: string) => Promise<void>;
  lose: (why: string) => Promise<void>;
  /** The server answers with a failure of this status. */
  refuse: (status: number) => Promise<void>;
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
        questions.push({
          answer: (a) => settle(() => resolve(a)),
          lose: (why) => settle(() => reject(new Error(why))),
          refuse: (status) => settle(() => reject(new ApiError(`refused ${status}`, undefined, undefined, status))),
        });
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
    await questions[2]!.answer('done');
    await questions[0]!.answer('running');
    await questions[1]!.lose('gone');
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
    await questions[1]!.lose('no connection');
    // Before anything is shown: an answer that says "running" would start a stopped clock again.
    await wait(BEAT);
    expect(questions).toHaveLength(3);
    await questions[0]!.answer('running');
    expect(failures).toEqual(['no connection']);
    expect(shown).toEqual(['running']);
  });

  it('stops asking at the end, and starts again when an answer to a button says that it goes on', async () => {
    const { following, questions } = server();
    void following.ask();
    await questions[0]!.answer('running');
    await wait(BEAT);
    await questions[1]!.answer('done');
    await wait(BEAT * 3);
    expect(questions).toHaveLength(2);
    void following.ask();
    await questions[2]!.answer('running');
    await wait(BEAT);
    expect(questions).toHaveLength(4);
  });

  it('asks, shows and says nothing any more once it is stopped', async () => {
    const { following, questions, shown, failures } = server({ goesOn: true });
    await wait(BEAT * 2);
    following.stop();
    await questions[0]!.answer('running');
    await questions[1]!.lose('gone');
    await wait(BEAT * 3);
    expect(questions).toHaveLength(2);
    expect(shown).toEqual([]);
    expect(failures).toEqual([]);
  });

  it('keeps the beat steady, or starts it anew with every answer shown', async () => {
    const steady = server({ goesOn: true });
    const anew = server({ goesOn: true, sinceAnswer: true });
    await wait(BEAT * 1.6);
    await steady.questions[0]!.answer('running');
    await anew.questions[0]!.answer('running');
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
    await questions[0]!.answer('running');
    await wait(BEAT * 3);
    expect(shown).toEqual(['done']);
    expect(questions).toHaveLength(1);
  });

  it('tells the failure of a question asked with words of its own there and not to fail', async () => {
    const { following, questions, failures } = server();
    const own: string[] = [];
    void following.ask((err) => own.push(err.message));
    await questions[0]!.lose('refused');
    expect(own).toEqual(['refused']);
    expect(failures).toEqual([]);
  });
});

describe.each([{ beat: 'a steady beat', sinceAnswer: false }, { beat: 'a beat anew with every answer', sinceAnswer: true }])('asking again after a failure, with $beat', ({ sinceAnswer }) => {
  const lost = (q: Question) => q.lose('no connection');
  const broken = (q: Question) => q.refuse(500);

  it.each([['no answer', lost], ['a 500', broken]])('asks again after %s to the first request, until it is answered', async (_, fail) => {
    const { following, questions, shown } = server({ sinceAnswer });
    void following.ask();
    await fail(questions[0]!);
    await wait(BEAT);
    expect(questions).toHaveLength(2);
    await fail(questions[1]!);
    await wait(BEAT);
    expect(questions).toHaveLength(3);
    await questions[2]!.answer('done');
    await wait(BEAT * 3);
    expect(shown).toEqual(['done']);
    expect(questions).toHaveLength(3);
  });

  it.each([404, 400])('stops at a %i before a first answer, and a click asks once', async (status) => {
    const { following, questions, failures } = server({ sinceAnswer, goesOn: true });
    await wait(BEAT);
    await questions[0]!.refuse(status);
    await wait(BEAT * 3);
    expect(questions).toHaveLength(1);
    void following.ask();
    await questions[1]!.refuse(status);
    await wait(BEAT * 3);
    expect(questions).toHaveLength(2);
    expect(failures).toEqual([`refused ${status}`, `refused ${status}`]);
  });

  it.each([404, 400])('stops at a %i after a first answer, until a click is answered with something that goes on', async (status) => {
    const { following, questions } = server({ sinceAnswer });
    void following.ask();
    await questions[0]!.answer('running');
    await wait(BEAT);
    await questions[1]!.refuse(status);
    await wait(BEAT * 3);
    expect(questions).toHaveLength(2);
    void following.ask();
    await questions[2]!.answer('running');
    await wait(BEAT);
    expect(questions).toHaveLength(4);
  });

  it('drops an answer to what was asked before a refusal, and takes one to what was asked after it', async () => {
    const { following, questions, shown } = server({ sinceAnswer });
    for (let i = 0; i < 3; i++) void following.ask();
    await questions[1]!.refuse(404);
    await questions[0]!.answer('running');
    await wait(BEAT * 3);
    expect(shown).toEqual([]);
    expect(questions).toHaveLength(3);
    await questions[2]!.answer('still running');
    await wait(BEAT);
    expect(shown).toEqual(['still running']);
    expect(questions).toHaveLength(4);
  });

  it('tells no failure after a refusal of what was asked before it: a page would say that it tries again', async () => {
    const { following, questions, failures } = server({ sinceAnswer });
    const button: string[] = [];
    void following.ask();
    void following.ask((err) => button.push(err.message));
    void following.ask();
    await questions[2]!.refuse(404);
    await broken(questions[0]!);
    await broken(questions[1]!);
    await wait(BEAT * 3);
    expect(questions).toHaveLength(3);
    expect(failures).toEqual(['refused 404']);
    // A button waits for its own answer.
    expect(button).toEqual(['refused 500']);
  });

  it('asks again after a failure of what has ended, until an answer comes', async () => {
    const { following, questions } = server({ sinceAnswer });
    void following.ask();
    await questions[0]!.answer('done');
    void following.ask();
    await broken(questions[1]!);
    await wait(BEAT);
    expect(questions).toHaveLength(3);
    await questions[2]!.answer('done');
    await wait(BEAT * 3);
    expect(questions).toHaveLength(3);
  });

  it('goes on after a failure that is newer than the answer shown, also if that one says it ended', async () => {
    const { following, questions } = server({ sinceAnswer });
    void following.ask();
    void following.ask();
    await lost(questions[1]!);
    await questions[0]!.answer('done');
    await wait(BEAT);
    expect(questions).toHaveLength(3);
  });
});
