import React from 'react';

/**
 * The "Version" row of the digest sidebar's "How this was made" card: the app version that wrote
 * the digest. Renders nothing (no heading, no placeholder) for digests stored before the stamp.
 */
export function DigestVersion({ version }: { version: string | null | undefined }) {
  if (!version) return null;
  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-4">
        <h3 className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">Version</h3>
      </div>
      <p className="font-mono text-ink/90 tabular-nums">{version}</p>
    </div>
  );
}
