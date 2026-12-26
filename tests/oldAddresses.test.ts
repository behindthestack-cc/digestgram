import { describe, expect, it } from 'vitest';
import { parseHash } from '../src/client/navigation/route.js';

/**
 * Every address a page of a released version could have had still names its page (#165). The patterns
 * are those of `parseHash` as each release had it; an address a release didn't know led to the list of
 * projects then, so none of those is here. What a page says when its thing is gone is the page's own.
 */

const PATTERNS: [since: string, address: string, route: object][] = [
  ['0.3.1', '', { name: 'projects' }],
  ['0.3.1', '#/', { name: 'projects' }],
  ['0.3.1', '#/setup', { name: 'setup' }],
  ['0.3.1', '#/settings', { name: 'settings' }],
  ['0.3.1', '#/new', { name: 'new' }],
  ['0.3.1', '#/projects', { name: 'projects' }],
  ['0.3.1', '#/project/prj_a', { name: 'project', id: 'prj_a' }],
  ['0.3.1', '#/run/run_a', { name: 'run', id: 'run_a' }],
  ['0.3.1', '#/digest/dig_a', { name: 'digest', id: 'dig_a' }],
  ['0.3.1', '#/library', { name: 'library' }],
  ['0.5.0', '#/collection/col_a', { name: 'collection', id: 'col_a' }],
  ['0.5.0', '#/collection/col_a?q=harbour', { name: 'collection', id: 'col_a' }],
  ['0.5.0', '#/selection/sel_a', { name: 'selection', id: 'sel_a' }],
  ['0.5.0', '#/selection/sel_a?q=harbour', { name: 'selection', id: 'sel_a' }],
  ['0.5.0', '#/selection/sel_a/new', { name: 'newSelection', id: 'sel_a', askAgain: false }],
  ['0.5.0', '#/selection/sel_a/new/ask-again', { name: 'newSelection', id: 'sel_a', askAgain: true }],
  ['0.5.0', '#/selection/sel_a/new/looser', { name: 'newSelection', id: 'sel_a', step: 'looser' }],
  ['0.5.0', '#/selection/sel_a/new/stricter', { name: 'newSelection', id: 'sel_a', step: 'stricter' }],
  ['0.5.0', '#/compare/sel_a/sel_b', { name: 'compare', a: 'sel_a', b: 'sel_b' }],
  ['0.6.0', '#/selection/sel_a/ask', { name: 'askQuestion', id: 'sel_a', from: null, after: null, question: '' }],
  ['0.6.0', '#/selection/sel_a/ask?q=Which%20gates%3F', { name: 'askQuestion', id: 'sel_a', question: 'Which gates?' }],
  ['0.6.0', '#/selection/sel_a/ask?from=ana_a', { name: 'askQuestion', id: 'sel_a', from: 'ana_a' }],
  ['0.6.0', '#/selection/sel_a/ask?after=analysis:ana_a', { name: 'askQuestion', id: 'sel_a', after: 'analysis:ana_a' }],
  ['0.6.0', '#/selection/sel_a/ask?after=digest:dig_a', { name: 'askQuestion', id: 'sel_a', after: 'digest:dig_a' }],
  ['0.6.0', '#/analysis/ana_a', { name: 'analysis', id: 'ana_a' }],
  ['0.6.0', '#/analysis/ana_a/3', { name: 'analysis', id: 'ana_a', finding: 3 }],
  ['0.6.0', '#/analyses/ana_a/ana_b', { name: 'sideBySide', a: 'ana_a', b: 'ana_b' }],
  ['0.6.0', '#/prompts', { name: 'prompts' }],
  ['0.6.0', '#/prompts/prm_a', { name: 'prompt', id: 'prm_a' }],
  ['0.7.0', '#/selection/sel_a/comments', { name: 'commentFetch', id: 'sel_a' }],
  ['0.7.0', '#/comments/cms_a', { name: 'comments', id: 'cms_a' }],
  ['0.7.0', '#/comments/cms_a?q=harbour', { name: 'comments', id: 'cms_a' }],
];

describe('the addresses of released versions', () => {
  it.each(PATTERNS)('since %s, "%s" opens its page', (_since, address, route) => {
    expect(parseHash(address)).toMatchObject(route);
  });
});
