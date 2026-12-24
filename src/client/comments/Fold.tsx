// A part of a comment set's page that is folded away until it is asked for.

import React from 'react';
import { ChevronRight } from 'lucide-react';

export function Fold({ title, open, onToggle, children }: { title: string; open?: boolean; onToggle?: (open: boolean) => void; children: React.ReactNode }) {
  return (
    <details className="group" open={open} onToggle={(e) => onToggle?.(e.currentTarget.open)}>
      <summary className="flex cursor-pointer list-none items-center gap-1 text-[13px] font-medium text-accent">
        <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" />
        {title}
      </summary>
      {children}
    </details>
  );
}
