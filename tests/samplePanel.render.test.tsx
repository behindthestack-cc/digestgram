import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SamplePanel } from '../src/client/SamplePanel.js';

const noop = () => {};
const sample = { paragraph: 'Das Ministerium bestätigte den Haushalt.', costUsd: 0.0123, postsUsed: 5 };

const render = (props: Partial<Parameters<typeof SamplePanel>[0]> = {}) =>
  renderToStaticMarkup(<SamplePanel sample={sample} loading={false} error={null} canRegenerate={false} spendUsd={0.05} onRegenerate={noop} {...props} />);

describe('the settings step: sample paragraph', () => {
  it('shows the paragraph with its cost, the posts used and the running planner spend', () => {
    const html = render();
    expect(html).toContain('Das Ministerium bestätigte den Haushalt.');
    expect(html).toContain('$0.01');
    expect(html).toContain('5 posts');
    expect(html).toContain('Planner spend');
  });

  it('disables Regenerate until the brief is edited, and enables it after', () => {
    expect(render({ canRegenerate: false })).toMatch(/<button[^>]* disabled=""[^>]*>[\s\S]*?Regenerate/);
    expect(render({ canRegenerate: true })).not.toMatch(/<button[^>]* disabled=""[^>]*>[\s\S]*?Regenerate/);
  });

  it('keeps Regenerate enabled after a failed sample, so it can be tried again', () => {
    expect(render({ sample: null, error: 'boom', canRegenerate: false })).not.toMatch(/<button[^>]* disabled=""[^>]*>[\s\S]*?Regenerate/);
  });

  it('does not show an earlier paragraph next to a failure, as if it matched the current brief', () => {
    const html = render({ error: 'boom', canRegenerate: false });
    expect(html).toContain('boom');
    expect(html).not.toContain('data-sample-paragraph');
  });

  it('shows the skip note instead of a paragraph when the sample was skipped', () => {
    const html = render({ sample: { paragraph: '', costUsd: 0, postsUsed: 0, note: 'Telegram is not connected, so no sample was written.' } });
    expect(html).toContain('Telegram is not connected, so no sample was written.');
    expect(html).not.toContain('data-sample-paragraph');
  });

  it('shows a progress line while writing and an error with the failure', () => {
    expect(render({ sample: null, loading: true })).toMatch(/Writing the sample/);
    expect(render({ sample: null, error: 'boom' })).toContain('boom');
  });
});
