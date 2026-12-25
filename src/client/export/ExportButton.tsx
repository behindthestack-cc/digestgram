// The one button that takes a result out of the app (#115): a ZIP with its method note.

import React from 'react';
import { Download } from 'lucide-react';

const LABEL = { analyses: 'Export all findings (ZIP)', digests: 'Export (ZIP)', comments: 'Export the whole set (ZIP)' };

export function ExportButton({
  of,
  id,
  since,
}: {
  of: 'analyses' | 'digests' | 'comments';
  id: string;
  /** Of an analysis: the earlier one that its page compares it with (#164). */
  since?: string;
}) {
  return (
    <a
      className="inline-flex items-center gap-2 rounded-md border border-rule bg-card px-2.5 py-1.5 text-[13px] font-medium text-ink transition-colors hover:bg-[#f3f0e9]"
      href={`/api/${of}/${id}/export${since ? `?since=${encodeURIComponent(since)}` : ''}`}
      download
    >
      <Download className="h-3.5 w-3.5" />
      {LABEL[of]}
    </a>
  );
}
