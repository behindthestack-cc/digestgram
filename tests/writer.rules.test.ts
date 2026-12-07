import { describe, expect, it } from 'vitest';
import { fixedChannels, fixedWindow, writerPosts } from './helpers/realProjectsOracle.js';

/** Spec #38, ticket #47: the writer's system prompt carries the style rules; sections follow the brief or the config's ids. */

const { systemPrompt, userPrompt } = await import('../src/server/pipeline/writer.js');
const { loadConfig } = await import('../src/server/config.js');
loadConfig();

const TIES = 'Coverage rank breaks ties and sets the order.';
const OUTSIDE = 'A story outside coverage gets in only when it dominates the window.';

function user(sections: string[], coverage: string[] = []): string {
  const posts = writerPosts(['Some post text.']);
  const ids = new Map(posts.map((p, i) => [p.key, `q${i}`]));
  return userPrompt(
    { projectName: 'Bubble', topic: 'Topic', coverage, sections, sourceNote: '', language: 'en', ...fixedWindow, channels: fixedChannels, posts } as never,
    ids,
  );
}

describe('writer system prompt rules', () => {
  const system = systemPrompt('en');

  it('states facts directly and names a source only for allegations, contested claims or an exclusive', () => {
    expect(system).toMatch(/State facts directly/);
    expect(system).toMatch(/allegation, a contested claim or one outlet's exclusive/);
    expect(system).toMatch(/at most once per paragraph/);
    expect(system).toMatch(/never chained/i);
  });

  it('keeps sentences light', () => {
    expect(system).toMatch(/one fact per sentence/i);
    expect(system).toMatch(/under ~25 words/);
    expect(system).toMatch(/at most two numbers/);
  });

  it('asks for clear, plain wording without stock phrases', () => {
    expect(system).toContain('Write a digest that reads like a well-edited briefing: clear, plain and factual, no hype, no filler.');
    expect(system).not.toMatch(/dense/);
    expect(system).toContain(
      '- One fact per sentence, under ~25 words, at most two numbers per sentence.\n- Use plain words. No stock phrases or filler openers (such as the dominant event of the week, gained relevance, to put this in context).',
    );
  });

  it('forbids reusing the brief wording and adopting the sources stance', () => {
    expect(system).toMatch(/Never reuse the wording of the brief/);
    expect(system).toMatch(/never adopt the stance of the sources/i);
  });

  it('covers the 5-7 most important stories, ranked by importance and channel count', () => {
    expect(system).toMatch(/5-7 most important stories/);
    expect(system).toMatch(/importance/);
    expect(system).toMatch(/number of channels/);
    expect(system).not.toContain('Coverage rank breaks ties');
    expect(system).not.toContain('outside coverage');
    expect(system).toContain('by the importance of their posts and the number of channels carrying them');
  });

  it('names the brief parts whose wording the digest must not reuse', () => {
    expect(system).toContain('what the reader wants, coverage or source note');
  });

  it('keeps the ~900-word budget and drops the old attribution and specifics lines', () => {
    expect(system).toMatch(/~900 words/);
    expect(system).not.toMatch(/Attribute claims to channels by name/);
    expect(system).not.toMatch(/Prefer specifics/);
  });

  it('defines each default section id in one line', () => {
    expect(system).toMatch(/- signals: early signs of what comes next: plans, announcements, shifts in position/);
    expect(system).toMatch(/- what_happened: /);
    expect(system).toMatch(/- notable_posts: /);
  });
});

describe('writer user prompt sections', () => {
  it('uses the brief headings word for word, in order, allowing one extra', () => {
    const u = user(['Alpha', 'Beta']);
    expect(u).toContain('Requested sections, in this order: Alpha | Beta');
    expect(u).toMatch(/word for word/);
    expect(u).toMatch(/Add at most one extra section/);
  });

  it('falls back to the config ids without brief sections', () => {
    expect(user([])).toMatch(/use these ids\): what_happened, signals, notable_posts/);
  });
});

describe('coverage-dependent story rules ride with the coverage line', () => {
  it('are in the writer input next to the coverage line when the brief has coverage', () => {
    const u = user([], ['Rates', 'Inflation']);
    expect(u).toContain(`Coverage, most important first: 1. Rates; 2. Inflation\n${TIES} ${OUTSIDE}\n`);
  });

  it('are absent without coverage', () => {
    const u = user([]);
    expect(u).not.toContain(TIES);
    expect(u).not.toContain(OUTSIDE);
  });
});
