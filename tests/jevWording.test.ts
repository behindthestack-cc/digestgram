import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildRequest, JEV_WORDING, jevSettings } from '../src/server/pipeline/jev.js';
import { getConfig } from '../src/server/config.js';

/**
 * The wording of Jev's questions has a number (#82). A selection's snapshot records it, and a
 * stored answer is only reused under the same number. This test notices when what a request says
 * changes and the number doesn't.
 */

/** Everything a request says apart from topic, posts and limits, which are invented and fixed here. */
function wording(): string {
  const posts = [
    { key: 'a', channel: 'C', text: 'X' },
    { key: 'b', channel: 'D', text: 'Y' },
  ];
  const settings = jevSettings(getConfig());
  const full = { topicStatement: 'T', coverage: ['U', 'V'], filterRules: ['R', 'S'] };
  const bare = { topicStatement: 'T', coverage: [], filterRules: [] };
  const requests = [
    buildRequest(posts, full, { ...settings, askKind: true }),
    buildRequest(posts, bare, { ...settings, askKind: false }),
  ].map(({ state, questions }) => ({ state, questions }));
  return createHash('sha256').update(JSON.stringify(requests)).digest('hex');
}

describe("the wording of Jev's questions", () => {
  it('has the number it had when its text was last changed', () => {
    expect(
      { number: JEV_WORDING, checksum: wording() },
      "What a request to Jev says has changed. Raise JEV_WORDING in src/server/pipeline/jev.ts, then put the new number and the checksum from this failure into this test. A selection's snapshot records the number, so old answers are never taken for answers to the new questions.",
    ).toEqual({ number: 1, checksum: '359d37c3a09966bbc2314d44f3ed2beb4e5bac44fe5035e4028262fbe4948c05' });
  });
});
