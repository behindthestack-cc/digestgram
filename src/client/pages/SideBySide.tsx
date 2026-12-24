// Two analyses next to each other, at #/analyses/<a>/<b>: each with its own filter in the address.
// On a phone one after the other.

import React from 'react';
import { AnalysisPage } from './Analysis';

export function SideBySidePage({ a, b }: { a: string; b: string }) {
  return (
    <div className="grid items-start gap-8 xl:grid-cols-2">
      <div className="min-w-0">
        <AnalysisPage id={a} prefix="a." stacked />
      </div>
      <div className="min-w-0 max-xl:border-t max-xl:border-rule max-xl:pt-6">
        <AnalysisPage id={b} prefix="b." stacked />
      </div>
    </div>
  );
}
