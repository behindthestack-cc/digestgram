// The numbers of findings, as links to them.

import React from 'react';
import { formatNumber } from '../ui';

/** More numbers than this are folded away. */
const SHOWN_REFERENCES = 12;

export function References({ analysisId, findings }: { analysisId: string; findings: number[] }) {
  const link = (n: number) => (
    <a
      key={n}
      href={`#/analysis/${analysisId}/${n}`}
      // The page goes to a finding when the address changes; the same number again doesn't change it.
      onClick={() => document.getElementById(`finding-${n}`)?.scrollIntoView({ block: 'center' })}
      aria-label={`Finding ${n}`}
      className="me-1 inline-block text-[12px] text-accent underline tabular-nums"
    >
      [{n}]
    </a>
  );
  if (findings.length <= SHOWN_REFERENCES) return <>{findings.map(link)}</>;
  return (
    <>
      {findings.slice(0, SHOWN_REFERENCES).map(link)}
      <details className="inline">
        <summary className="inline cursor-pointer text-[12px] text-accent underline">and {formatNumber(findings.length - SHOWN_REFERENCES)} more</summary>{' '}
        {findings.slice(SHOWN_REFERENCES).map(link)}
      </details>
    </>
  );
}
