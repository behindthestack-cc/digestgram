import React from 'react';

/**
 * The app version in the navigation sidebar footer. Renders nothing until the version is known
 * (still loading, or the request failed). `compact` is the collapsed rail's short form.
 */
export function AppVersion({ version, compact }: { version: string | null | undefined; compact?: boolean }) {
  if (!version) return null;
  return (
    <p
      title={`Digestgram ${version}`}
      className={
        compact
          ? 'max-w-full truncate text-center font-mono text-[10px] text-muted'
          : 'px-1 font-mono text-[11.5px] text-muted'
      }
    >
      {compact ? version : `v${version}`}
    </p>
  );
}
