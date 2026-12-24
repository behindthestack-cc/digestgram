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
    // Longer than the limit below, because the mark of a cut text is something Jev reads too.
    { key: 'b', channel: 'D', text: 'Y'.repeat(20) },
  ];
  const settings = { ...jevSettings(getConfig()), maxCharsPerPost: 10 };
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
    ).toEqual({ number: 1, checksum: 'ec134fac9ce593ef9133f4c30c908df7627d4acd1f21d5347023e969c49cb4fa' });
  });
});
