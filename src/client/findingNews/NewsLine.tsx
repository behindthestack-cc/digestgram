// Near the top of a repeated analysis, above its answer: that something is new, and the way to where
// it is shown.

import React from 'react';
import { newsHeadline, type NewsView } from '../../shared/findingNews';

export function NewsLine({ view, sectionId }: { view: NewsView | null; sectionId: string }) {
  if (!view) return null;
  // The address is that of the page itself, so the link scrolls instead of changing it.
  const go = () => {
    const section = document.getElementById(sectionId);
    section?.scrollIntoView({ behavior: 'smooth' });
    section?.focus({ preventScroll: true });
  };
  return (
    <p className="text-[14px] break-words text-ink">
      {view.notCompared ?? `Since the earlier analysis: ${newsHeadline(view.counts)}`}{' '}
      <button type="button" className="cursor-pointer text-accent underline" onClick={go}>
        Go to “What is new”
      </button>
    </p>
  );
}
