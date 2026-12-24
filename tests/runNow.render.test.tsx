import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RunNow } from '../src/client/RunNow.js';

const noop = () => {};

function render(props: Partial<Parameters<typeof RunNow>[0]> = {}) {
  return renderToStaticMarkup(<RunNow lookbackHours={168} onStart={noop} prompts={[]} {...props} />);
}

describe('Run now window select', () => {
  it('offers 24 hours, 2, 3, 7 and 14 days', () => {
    const html = render();
    for (const label of ['24 hours', '2 days', '3 days', '7 days', '14 days']) expect(html).toContain(`>${label}</option>`);
    for (const value of [24, 48, 72, 168, 336]) expect(html).toContain(`value="${value}"`);
  });

  it('prefills the project lookback', () => {
    expect(render({ lookbackHours: 168 })).toMatch(/<option value="168" selected="">7 days<\/option>/);
    expect(render({ lookbackHours: 24 })).toMatch(/<option value="24" selected="">24 hours<\/option>/);
  });

  it('keeps a lookback outside the offered options selectable', () => {
    expect(render({ lookbackHours: 720 })).toMatch(/<option value="720" selected="">720 hours<\/option>/);
  });

  it('has a Run now button, disabled while a run is in progress', () => {
    expect(render()).toContain('Run now');
    const html = render({ running: true });
    expect(html).toContain('Run in progress');
    expect(html).toMatch(/<button[^>]*disabled/);
  });
});
