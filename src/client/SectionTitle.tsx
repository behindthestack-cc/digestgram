import React from 'react';

/**
 * Small uppercase heading with an optional right-aligned action. Kept free of any other
 * imports (no icon library) so server-side render tests can import it directly.
 */
export function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-4">
      <h3 className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">{children}</h3>
      {action}
    </div>
  );
}
