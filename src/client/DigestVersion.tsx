import React from 'react';
import { SectionTitle } from './SectionTitle';

/**
 * The "Version" row of the digest sidebar's "How this was made" card: the app version that wrote
 * the digest. Renders nothing (no heading, no placeholder) for digests stored before the stamp.
 */
export function DigestVersion({ version }: { version: string | null | undefined }) {
  if (!version) return null;
  return (
    <div>
      <SectionTitle>Version</SectionTitle>
      <p className="font-mono text-ink/90 tabular-nums">{version}</p>
    </div>
  );
}
